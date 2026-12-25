import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {researchQuestion} from '../ai-agent/research-question.mjs';
import {digest} from '../ai-agent/research-index-http.mjs';
import {monitorCycle,monitorPreview} from '../ai-agent/research-monitor.mjs';
import {routeDigest} from '../ai-agent/skill-routing.mjs';
import {runtimeDependencies} from './dependencies.mjs';
import {createRuntimePrivateMaterials} from './private-material-runtime.mjs';
import {createRuntimeChatController} from './chat.mjs';
import {createLiteratureMonitor,readDue} from './monitor.mjs';

const opts={skip:process.env.RH_MONITOR_REPLAY!=='1'&&'requires guarded local DB and archived public receipts'};
const out=process.env.RH_MONITOR_EVIDENCE||'.tmp/monitor-cycle';
const json=file=>JSON.parse(readFileSync(file,'utf8'));
const archive='docs/testing/evidence/qiyan-a23-cycles-2026-12-23/';
const save=(name,data)=>{
 mkdirSync(out,{recursive:true});
 writeFileSync(join(out,name+'.json'),JSON.stringify(data,null,2)+'\n',{mode:0o600});
};

test('02.4 | archived date-refinement responses preserve the original RCT query',opts,()=>{
 const ranges=[4,8,10,16].map(n=>{
  const {payload,a}=json('.tmp/p25/rj'+n+'.json');
  const pack=payload.hubWebEvidence,r=pack.tools[0].receipt;
  assert.match(pack.hash,/^[0-9a-f]{64}$/);
  assert.equal(pack.hash,a.meta.provenance.webEvidence.hash);
  assert.match(r.query,/PUB_TYPE:"Randomized Controlled Trial"/);
  const ids=pack.sources.map(s=>s.pmid);
  assert.equal(new Set(ids).size,10);
  return {n,retrievedAt:r.retrievedAt,query:r.query,pages:r.pages,returned:r.returned,
   status:r.status,reason:r.reason,rawHashes:r.requests.map(x=>x.rawHash||null),ids};
 });
 const [one,repeat,partial,three]=ranges;
 assert.equal(one.query,repeat.query);
 assert.deepEqual(one.ids,repeat.ids);
 assert.equal(one.query.replace('2025-12-25','2023-12-25'),three.query);
 assert.notEqual(one.query,three.query);
 assert.equal(partial.query,three.query);
 assert.equal(partial.reason,'RESEARCH_INDEX_TIMEOUT');
 assert.deepEqual(ranges.map(r=>[r.status,r.pages,r.returned,r.rawHashes.filter(Boolean).length]),
  [['complete',2,15,2],['complete',2,15,2],['partial',1,10,1],['complete',2,20,2]]);
 const fresh=three.ids.filter(p=>!one.ids.includes(p));
 assert.equal(fresh.length,8);
 save('range',{archived:true,ranges,newToSelectedList:fresh});
});

function readCycles(){
 const first=json('docs/testing/evidence/qiyan-agent-six-2026-12-22/a23-cycle-one.json').item;
 const later=['2026-12-23T08-40-33-036Z','2026-12-24T12-39-48-026Z'].map(day=>{
  const file=archive+day+'/';
  const original=json(file+'response.json');
  assert.deepEqual(json(file+'checked.json'),original);
  assert.equal(original.record.createdAt,first.record.createdAt);
  assert.equal(original.record.until,first.record.until);
  assert.equal(original.consent,first.consent);
  assert.deepEqual(original.preview,first.preview);
  assert.deepEqual(original.last.receipts.map(r=>[r.pages,r.requests.length]),[[2,2],[2,4]]);
  return original;
 });
 const rows=[first,...later];
 assert.deepEqual(later[0].updates[0],first.updates[0]);
 assert.deepEqual(later[1].updates,later[0].updates);
 assert.equal(later[0].updates[1].added[0].pmid,'43225209');
 const summary=rows.map(({record,last,updates},i)=>{
  if(i>0)assert.ok(Date.parse(last.at)>=Date.parse(rows[i-1].record.next));
  const sum=k=>last.receipts.reduce((a,r)=>a+r[k],0);
  assert.equal(last.status,'complete');
  assert.equal(sum('returned'),sum('known')+sum('crossDuplicates')+last.added);
  return {attempt:record.attempt,at:last.at,added:last.added,known:sum('known'),
   cross:sum('crossDuplicates'),batches:updates.map(b=>b.added.length)};
 });
 assert.deepEqual(summary.map(r=>[r.attempt,r.known,r.cross,r.added]),[[1,5,2,13],[2,16,3,1],[3,17,3,0]]);
 save('natural',{archived:true,preview:first.preview,createdAt:first.record.createdAt,until:first.record.until,summary});
 return rows;
}

// Only public linkage keys reconstructed from the archived baseline. Never restore a live subscription.
function seed(first){
 const source=json('.tmp/agent-six/primary.json').z.messages[3].meta.provenance;
 const plan=researchQuestion('最新的针灸 领域 关于治疗抑郁症有那些方案',{asOf:'2026-12-22'});
 const snapshot={plan,review:{topic:plan.topic,frozen:false},version:source.webOutput.version,
  sources:source.webEvidence.sources.map(({pmid,doi,url})=>({pmid,doi,url}))};
 assert.deepEqual(monitorPreview(snapshot),first.preview);
 const identities=[];
 for(const row of [...snapshot.sources,...first.updates[0].added]){
  const pmid=row.pmid||'',doi=row.doi?digest(row.doi.toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//,'')):'',url=digest(row.url);
  const known=identities.find(x=>(pmid&&x.pmid===pmid)||(doi&&x.doi===doi)||x.urls.includes(url));
  if(known){
   known.pmid||=pmid;known.doi||=doi;
   if(!known.urls.includes(url))known.urls.push(url);
  }else identities.push({pmid,doi,urls:[url]});
 }
 const seen={version:snapshot.version,identities};
 seen.checksum=routeDigest(seen);
 return {snapshot,seen};
}

function archivedRequests(){
 const directory=archive+'independent-1798006136122154000/';
 const requests=json(directory+'requests.json');
 const responses=['pmc0.json','pmc1.json','search0.json','articles0.xml','search1.json','articles1.xml'].map((name,n)=>{
  const bytes=readFileSync(directory+name),item=requests[n];
  assert.equal(item.status,'200');assert.equal(item.exit,0);
  assert.equal(digest(bytes),item.hash);
  return {bytes,hash:item.hash,url:new URL(item.url),type:name.endsWith('.xml')?'application/xml':'application/json'};
 });
 const batches=[];
 let mismatch;
 async function cycle(args){
  const calls=[],inject=batches.length===0;
  const result=await monitorCycle({...args,fetchImpl:async href=>{
   const n=calls.length,entry=responses[n],url=new URL(href);
   try{
    assert.equal(url.origin+url.pathname,entry.url.origin+entry.url.pathname);
    assert.deepEqual([...url.searchParams],[...entry.url.searchParams]);
   }catch(e){mismatch=e;throw e;}
   calls.push(n);
   if(inject&&n===5)return new Response('',{status:503});
   return new Response(entry.bytes,{headers:{'content-type':entry.type}});
  }});
  batches.push(calls.length);
  return result;
 }
 function check(view,count){
  if(mismatch)throw mismatch;
  assert.deepEqual(batches,Array(count).fill(6));
  const raw=view.last.receipts.flatMap(r=>r.requests.map(t=>t.rawHash)).filter(Boolean);
  assert.deepEqual(raw,responses.slice(0,count===1?5:6).map(r=>r.hash));
 }
 return {cycle,check};
}

test('02.4 | isolated app-role PG replay, page failure, next-cycle recovery, duplicate claim and rollback',opts,async()=>{
 const [first,second]=readCycles(),{snapshot,seen}=seed(first),replay=archivedRequests();
 const root=process.env.RH_TEST_WORKSPACE_ROOT||new URL('../../../',import.meta.url).pathname;
 const {loadFixtureInput}=await import(join(root,'app/server/scripts/wp01/local-config.mjs'));
 const {assertFixtureTarget,withFixtureTransaction}=await import(join(root,'app/server/scripts/wp01/fixture-guard.mjs'));
 const {env}=loadFixtureInput(join(root,'.superpowers/sdd/implementation-plan/wp01-full-baseline-target.json'));
 assert.equal((await assertFixtureTarget(env)).databaseName,'wp01_test_full_baseline');
 const {ids}=json(join(root,'.tmp/researchhub-knowledge-local/runtime.json'));
 const owner={tenantId:ids.tenant,studyGroupId:ids.group,researchProjectId:ids.project,accountId:ids.owner};
 const {load,require}=runtimeDependencies();
 const scope={product:'researchhub',allowedTenantIds:[ids.tenant],defaultTenantId:ids.tenant,enabledWorkerKinds:['knowledge-chat']};
 const agentId=ids.tenant+'-kb-research',sid='rh-cycle25-'+randomUUID(),rollback=Symbol('rollback');
 const runtime=await createRuntimePrivateMaterials({config:{scope},services:{billing:{},tools:{},provider:{}},prisma:{app:{}},load,agentId});
 const context=tx=>tx.$queryRawUnsafe("SELECT set_config('app.tenant_id',$1,true),set_config('app.study_group_id',$2,true),set_config('app.research_project_id',$3,true),set_config('app.account_id',$4,true)",ids.tenant,ids.group,ids.project,ids.owner);
 const where={...owner,action:'hub.review.monitor',meta:{path:['ref','sessionId'],equals:sid}};
 const views=[];
 let authChecks=0;
 await assert.rejects(withFixtureTransaction(env,'app',async tx=>{
  await context(tx);
  const account=await tx.account.findFirstOrThrow({where:{id:ids.owner,tenantId:ids.tenant,status:'active'}});
  assert.equal(account.isTenantAdmin,false);
  const user={...owner,authVersion:account.authVersion,role:account.role,isTenantAdmin:false};
  await tx.session.create({data:{...owner,id:sid,agentId,title:'合成跟踪回放',channel:'knowledge',contextKey:'hub:lingshu-xinyu:conversation:'+randomUUID()}});
  const msg=await tx.message.create({data:{tenantId:ids.tenant,sessionId:sid,role:'assistant',content:'合成跟踪回放',meta:{snapshot}}});
  const ref={sessionId:sid,messageId:msg.id,version:snapshot.version};
  const latest=async()=>tx.auditLog.findFirstOrThrow({where,orderBy:[{createdAt:'desc'},{id:'desc'}]});
  const day=86400000,base=Date.now()-4*day;
  let clock=base;
  const gate={
   tenantId:ids.tenant,transaction:(_,fn)=>fn(tx),cycle:replay.cycle,now:()=>clock,
   async authorize(db,u,id){
    assert.equal(id,sid);
    const actor=await runtime.authorizeHubSession(db,u,id);
    assert.equal(await runtime.routing.canMonitor(db,actor),true);
    const skills=await runtime.routing.reviewSkills(db,actor);
    assert.ok(skills.search&&skills.pubmed);authChecks++;
    return actor;
   },
   async snapshot(db,actor,key){
    assert.deepEqual(key,ref);assert.equal(actor.accountId,owner.accountId);
    const row=await db.message.findFirstOrThrow({where:{tenantId:ids.tenant,sessionId:sid,id:key.messageId,role:'assistant'}});
    return row.meta.snapshot;
   },
  };
  // Constrain the worker to this transaction's one synthetic route. Never start a scheduler.
  const claims=async()=>{
   const rows=await readDue({withTenantTransaction:(_t,_g,_p,fn)=>fn(tx)},ids.tenant,ids.group,ids.project);
   return rows.filter(r=>r.ref?.sessionId===sid&&r.ref.messageId===msg.id&&r.accountId===ids.owner);
  };
  const controller=createRuntimeChatController({load,require,getChat:()=>({monitor:createLiteratureMonitor({...gate,due:async()=>[]})})});
  const api=new controller(),args=[{user},sid,msg.id,ref.version,{}];
  const inspect=()=>api.inspectMonitor(...args);
  const fresh=await inspect();
  assert.equal(fresh.record,null);
  await api.changeMonitor(...args,{action:'subscribe',consent:fresh.consent,revision:null});
  const start=await latest();
  assert.equal(start.meta.attempt,0);
  // Align the reconstructed first checkpoint with the simulated clock. Keep the
  // original callbacks in the separate, unmodified natural-cycle record.
  const at=new Date(base+10000).toISOString();
  const baseline=[{at,added:first.updates[0].added}];
  await tx.auditLog.create({data:{...owner,action:start.action,target:start.target,meta:{...start.meta,
   seen,updates:baseline,last:{...first.last,at},attempt:1,due:Date.parse(at)+day,revision:randomUUID()}}});
  clock=Date.parse(at);
  views.push(await inspect());
  const signal=new AbortController().signal;
  async function tick(route){
   assert.equal(route.length,1);
   const worker=createLiteratureMonitor({...gate,due:async()=>route});
   await worker.tick(signal);
   await worker.stop();
  }
  let routes=await claims();
  await tick(routes); // Not yet due according to this test's clock.
  assert.deepEqual(await inspect(),views[0]);
  for(let i=1;i<=3;i++){
   clock=Date.parse(views.at(-1).record.next);
   routes=await claims();
   await tick(routes);
   const view=await inspect();
   assert.equal(Date.parse(view.last.at)-Date.parse(views.at(-1).last.at),day);
   assert.equal(view.record.attempt,i+1);
   assert.equal(view.record.state,'waiting');
   assert.equal(view.last.status,i===1?'partial':'complete');
   replay.check(view,i);
   const checkpoint=(await latest()).meta;
   if(i===1){
    assert.deepEqual(checkpoint.seen,seen);
    assert.equal(view.last.receipts[1].requests.at(-1).status,503);
    assert.deepEqual(view.updates,baseline);
    assert.equal(view.last.added,0);
   }else{
    assert.deepEqual(view.updates.map(x=>x.added),second.updates.map(x=>x.added));
    assert.deepEqual(view.last.receipts.map(r=>r.pages),[2,2]);
    if(i===3)assert.deepEqual(view.updates,views[2].updates);
    assert.equal(view.last.receipts.reduce((a,r)=>a+r.crossDuplicates,0),3);
    assert.equal(view.last.receipts.reduce((a,r)=>a+r.known,0),i===2?16:17);
    assert.equal(view.last.added,i===2?1:0);
   }
   views.push(view);
   await tick(routes); // Stale claim with old revision after worker restart.
   assert.deepEqual(await inspect(),view);
   assert.deepEqual((await latest()).meta,checkpoint);
   replay.check(view,i);
  }
  assert.equal(await tx.auditLog.count({where}),8); // subscribe, seed, 3 claims and 3 outcomes
  throw rollback;
 }),err=>err===rollback);
 await withFixtureTransaction(env,'app',async tx=>{
  await context(tx);
  assert.equal(await tx.session.count({where:{...owner,id:sid}}),0);
  assert.equal(await tx.auditLog.count({where}),0);
 },{readOnly:true});
 save('replay',{simulatedClock:true,archivedNetwork:true,rolledBack:true,authChecks,
  views:views.map(({preview,record:{revision,...record},last,updates})=>({preview,record,last,updates}))});
});
