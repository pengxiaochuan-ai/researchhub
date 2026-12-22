import test from 'node:test';
import assert from 'node:assert/strict';
import {createLiteratureMonitor} from './monitor.mjs';

const user={tenantId:'t',accountId:'u',studyGroupId:'g',researchProjectId:'p',authVersion:1};
const ref={sessionId:'s',messageId:'m',version:'9'.repeat(64)};
function fixture(){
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
  cycle:async({previous,authorize})=>{
   calls++;
   await authorize();
   if(execute)return execute();
   return {status:'complete',reason:null,seen:['first'],receipts:[],added:previous?[]:[{title:'new'}]};
  },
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
