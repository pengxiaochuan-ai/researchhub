import test from 'node:test';
import assert from 'node:assert/strict';
import {createLiteratureMonitor} from './monitor.mjs';

const user={tenantId:'t',accountId:'u',studyGroupId:'g',researchProjectId:'p',authVersion:1};
const ref={sessionId:'s',messageId:'m',version:'9'.repeat(64)};
function fixture(overrides={}){
 let time=Date.now(),records=[],access=true,calls=0,execute;
 const tx={auditLog:{
  findFirst:async({where})=>records.slice().reverse().find(a=>Object.entries(where).every(([k,v])=>a[k]===v)),
  createMany:async({data})=>{records.push(structuredClone(data));}
 }};
 let lock=Promise.resolve();
 const make=()=>createLiteratureMonitor({tenantId:'t',now:()=>time,
  transaction:(u,fn)=>{
   const next=lock.then(()=>fn(tx));lock=next.catch(()=>{});return next;
  },
  async authorize(tx,u){
   if(!access)throw Object.assign(Error('denied'),{status:403});
   return u;
  },
  snapshot:async()=>({version:ref.version,review:{topic:'x'},plan:{topic:'x'}}),
  preview:()=>({topic:'x',queries:[]}),
  cycle:async({previous,authorize,signal})=>{
   calls++;
   await authorize();
   if(execute)return execute({previous,signal});
   return {status:'complete',reason:null,seen:['first'],receipts:[],added:previous?[]:[{title:'new'}]};
  },
  ...overrides,
  due:async()=>{const r=records.at(-1)?.meta;return r?[{...user,ref,revision:r.revision}]:[];}
 });
 const m=make(),read=()=>m.inspect(user,ref);
 const enroll=async()=>{
  const v=await read();
  return m.set(user,ref,{action:'subscribe',consent:v.consent,revision:v.record?.revision??null});
 };
 return {read,enroll,m,make,tick:(owner=m)=>owner.tick(new AbortController().signal),
  revoke:()=>{access=false;},calls:()=>calls,run:f=>{execute=f;},day:()=>{time+=86400000;}};
}
test('confirmation, revision and owner bind a recurring search; restarted and concurrent workers see one delivery',async()=>{
 const f=fixture();
 assert.equal((await f.read()).record,null);
 await assert.rejects(f.m.set(user,ref,{action:'subscribe',revision:null,consent:'invalid'}),{status:409});
 await f.enroll();
 await assert.rejects(f.enroll(),{status:409});
 await Promise.all([f.tick(),f.tick(f.make())]);
 assert.equal(f.calls(),1);
 assert.equal((await f.read()).updates.length,1);
 assert.equal((await f.m.inspect({...user,accountId:'other'},ref)).record,null);
 await f.tick();assert.equal(f.calls(),1);
 f.day();await f.tick(f.make());assert.equal(f.calls(),2);
 assert.equal((await f.read()).last.added,0);assert.equal((await f.read()).updates.length,1);
 for(let i=0;i<6;i++)f.day();
 await f.tick();assert.equal(f.calls(),2);
 assert.equal((await f.read()).record.state,'expired');
});
test('owner can stop after source revocation; late worker cannot publish',async()=>{
 const f=fixture();await f.enroll();
 f.run(async()=>{
  f.revoke();
  const view=await f.read();assert(view.restricted&&!view.updates);
  await f.m.set(user,ref,{action:'stop',revision:view.record.revision});
  return {status:'complete',seen:[1],added:[1],receipts:[]};
 });
 await f.tick();await f.tick();assert.equal(f.calls(),1);
 await assert.rejects(f.read(),{status:403});
});
test('incomplete results never advance the identity set; rejected cursors stop polling',async()=>{
 const f=fixture();await f.enroll();
 f.run(()=>({status:'partial',seen:[1],added:[1],receipts:[]}));
 await f.tick();assert.deepEqual((await f.read()).updates,[]);
 f.day();f.run(null);await f.tick();assert.equal((await f.read()).updates.length,1);
 f.day();f.run(()=>{throw Object.assign(Error('bad cursor'),{status:409});});
 await f.tick();assert.equal((await f.read()).record.state,'restricted');
 assert.deepEqual((await f.read()).updates,[]);
});
test('revoked authorization before claim blocks public traffic',async()=>{
 const f=fixture();await f.enroll();f.revoke();await f.tick();assert.equal(f.calls(),0);
});

test('normal project RLS is set before reading due metadata, with bounded cross-group pagination',async()=>{
 const {createDueReader}=await import('./monitor.mjs');
 const scopes=[];
 const groupIds=['g1','g2'];
 const projects=Array.from({length:27},(_,n)=>'p'+String(n).padStart(2,'0'));
 const db={withTenantTransaction:async(t,g,p,fn)=>{
  assert.equal(t,'t');
  if(!g)return fn({studyGroup:{findMany:async({where})=>groupIds.filter(k=>!where.id||k>=where.id.gte).map(id=>({id}))}});
  if(!p)return fn({researchProject:{findMany:async({where,take})=>(g==='g1'?projects:['p27']).filter(k=>!where.id||k>where.id.gt).slice(0,take).map(id=>({id}))}});
  return fn({$queryRaw:async(_,tenant,group,project)=>{
   assert.deepEqual([tenant,group,project],[t,g,p]);
   scopes.push(g+'/'+p);
   return p==='p27'?[p]:[];
  }});
 }};
 const due=createDueReader(db,'t');
 assert.deepEqual(await due(),[]);
 assert.equal(scopes.length,24);
 assert.deepEqual(await due(),['p27']);
 assert.equal(new Set(scopes).size,28);
 assert.equal(scopes.length,28);
});

test('read deadline preserves the last successful snapshot, records failure and does not reclaim before tomorrow',async t=>{
 const f=fixture();
 await f.enroll();await f.tick();
 const first=await f.read();
 const timeout=new AbortController();
 t.mock.method(AbortSignal,'timeout',()=>timeout.signal);
 f.day();
 f.run(({signal})=>{
  timeout.abort(new DOMException('deadline','TimeoutError'));
  signal.throwIfAborted();
 });
 await f.tick();
 const failed=await f.read();
 assert.equal(failed.record.state,'waiting');
 assert.equal(failed.last.status,'failed');
 assert.equal(failed.last.reason,'RESEARCH_INDEX_TIMEOUT');
 assert.deepEqual(failed.updates,first.updates);
 assert.equal(Date.parse(failed.record.next)-Date.parse(first.record.next),86400000);
 assert.equal(failed.record.until,first.record.until);
 assert.equal(failed.consent,first.consent);
 await f.tick(f.make());assert.equal(f.calls(),2);
 t.mock.restoreAll();
 f.day();f.run(({previous})=>{
  assert.deepEqual(previous,['first']);
  return {status:'complete',seen:['first','next'],added:[{title:'next'}],receipts:[]};
 });
 await f.tick(f.make());
 const ok=await f.read();
 assert.equal(ok.record.attempt,3);
 assert.equal(ok.updates.length,2);
 assert.deepEqual(ok.updates[0],first.updates[0]);
});

test('actual paginated reader commits once across a second-page failure, worker restart, and later duplicates',async()=>{
 const {researchQuestion}=await import('../ai-agent/research-question.mjs');
 const {monitorCycle,monitorPreview}=await import('../ai-agent/research-monitor.mjs');
 const plan=researchQuestion('最新的针灸 领域 关于治疗抑郁症有那些方案',{asOf:'2026-12-22'});
 const source={plan,review:{topic:plan.topic,frozen:false},version:ref.version,sources:[{pmid:'101'}]};
 let fail=true;
 const offsets=[];
 const fetchImpl=async href=>{
  const q=new URL(href).searchParams;
  if(q.has('query')){
   const start=q.get('cursorMark')==='mark2'?5:0;
   offsets.push(start);
   const result=Array.from({length:5},(_,i)=>({id:String(101+i+start),source:'MED',title:'Result '+i}));
   return Response.json({hitCount:14,resultList:{result},nextCursorMark:'mark2'});
  }
  if(q.has('term')){
   const offset=Number(q.get('retstart'));
   if(fail&&offset)return new Response(null,{status:503});
   return Response.json({esearchresult:{count:'6',retstart:String(offset),idlist:offset?['110']:['201','202','203','204','205']}});
  }
  const xml=q.get('id').split(',').map(id=>'<PubmedArticle><MedlineCitation><PMID>'+id+'</PMID><Article><ArticleTitle>Study '+id+'</ArticleTitle></Article></MedlineCitation></PubmedArticle>').join('');
  return new Response('<PubmedArticleSet>'+xml+'</PubmedArticleSet>',{headers:{'content-type':'application/xml'}});
 };
 const f=fixture({snapshot:async()=>source,preview:monitorPreview,cycle:input=>monitorCycle({...input,fetchImpl})});
 await f.enroll();await f.tick();
 const failed=await f.read();
 assert.equal(failed.last.status,'partial');assert.equal(failed.last.receipts[1].reason,'RESEARCH_INDEX_HTTP');
 assert.equal(failed.last.added,0);assert.deepEqual(failed.updates,[]);
 fail=false;
 await f.tick(f.make());assert.deepEqual(offsets,[0,5]);
 f.day();await Promise.all([f.tick(),f.tick(f.make())]);
 const ok=await f.read();
 assert.equal(ok.last.status,'complete');
 assert.equal(ok.last.added,14);assert.equal(ok.last.receipts[1].crossDuplicates,1);
 assert.deepEqual(ok.last.receipts.map(r=>r.pages),[2,2]);
 assert.equal(ok.record.createdAt,failed.record.createdAt);
 assert.equal(ok.record.until,failed.record.until);
 f.day();await f.tick(f.make());
 const duplicate=await f.read();
 assert.equal(duplicate.last.added,0);assert.deepEqual(duplicate.updates,ok.updates);
 assert.deepEqual(offsets,[0,5,0,5,0,5]);
});
