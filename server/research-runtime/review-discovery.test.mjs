import test from 'node:test';
import assert from 'node:assert/strict';
import {createDiscoveryService} from './review-discovery.mjs';
import {createKnowledgeClient} from '../../src/knowledge-session.js';

const user={tenantId:'t',accountId:'u',studyGroupId:'g',researchProjectId:'p'};
const ref={sessionId:'sid',messageId:'mid',version:'a'.repeat(64),kind:'trend'};
function fixture(){
 const records=[];
 let active=true,clock=Date.parse('2026-12-22T06:00:00Z'),count=0,runner;
 const now=()=>new Date(clock++);
 const tx={auditLog:{
  async findFirst({where}){
   return records.slice().reverse().find(r=>Object.entries(where).every(([k,v])=>k==='meta'?r.meta.requestKey===v.equals:r[k]===v));
  },
  async createMany({data}){records.push({...data,createdAt:now()});return {count:1};}
 }};
 const service=createDiscoveryService({
  now,transaction:async(u,f)=>f(tx),
  snapshot:async(_,u,r)=>active&&u.accountId===user.accountId&&r.sessionId===ref.sessionId?{version:ref.version,
   plan:{topic:'公开主题'},review:{topic:'公开主题',frozen:false},sources:[]}:null,
  preview:({kind})=>({kind,topic:'公开主题',queries:[{index:'pubmed',query:'public'}]}),
  run:async(input,options)=>{count++;await options.authorize();return runner?runner(input,options):{kind:input.kind,status:'complete',receipts:[]};}
 });
 return {records,service,set:f=>{runner=f;},revoke:()=>{active=false;},count:()=>count,advance:ms=>{clock+=ms;},
  async body(){const {previewHash}=await service.inspect(user,ref);return {requestKey:'discovery-001',previewHash,allowPublicSearch:true};}};
}
test('preview and reopening do not run searches; receipt, project, owner and version are bound',async()=>{
 const f=fixture(),input=await f.body(),{service:s}=f;
 assert.equal(f.count(),0);assert.equal(f.records.length,0);
 const result=await s.execute(user,ref,input);
 assert.equal(result.record.state,'complete');assert.deepEqual(await s.inspect(user,ref),result);
 assert.deepEqual(await s.execute(user,ref,input),result);assert.equal(f.count(),1);
 assert.equal((await s.inspect({...user,researchProjectId:'different'},ref)).record,null);
 for(const [u,r] of [[{...user,accountId:'a'},ref],[user,{...ref,version:'d'.repeat(64)}],[user,{...ref,sessionId:'cross'}]]){
  await assert.rejects(s.inspect(u,r),{status:403});
 }
 assert.equal(f.records.length,2);
});
test('explicit consent only, no added input, mismatched preview or changed scopes',async()=>{
 const f=fixture(),input=await f.body(),{service:s}=f;
 for(const body of [{...input,text:'private'},{...input,allowPublicSearch:false},{...input,requestKey:''}]){
  await assert.rejects(s.execute(user,ref,body),{status:400});
 }
 await assert.rejects(s.execute(user,{...ref,kind:'novelty'},input),{status:409});
 assert.equal(f.count(),0);
});
test('concurrent consent or lost acknowledgement cannot start a second request; stale attempt cannot publish',async()=>{
 const f=fixture(),body=await f.body(),{service:s}=f;
 const entered=Promise.withResolvers(),hold=Promise.withResolvers();
 f.set(async()=>{entered.resolve();await hold.promise;return {kind:'trend',status:'complete'};});
 const result=s.execute(user,ref,body);
 await entered.promise;
 assert.equal((await s.execute(user,ref,{...body,requestKey:'discovery-002'})).record.state,'pending');
 assert.equal(f.count(),1);
 f.advance(150000);
 assert.equal((await s.inspect(user,ref)).record.state,'interrupted');
 hold.resolve();await assert.rejects(result,{status:409});
 assert.equal((await s.execute(user,ref,body)).record.state,'interrupted');
 assert.equal((await s.execute(user,ref,{...body,requestKey:'discovery-003'})).record.state,'complete');
});
test('revocation during the public request prevents publication and hides historical receipts',async()=>{
 const f=fixture();
 f.set(async(_,o)=>{f.revoke();await o.authorize();});
 await assert.rejects(f.service.execute(user,ref,await f.body()),{status:403});
 assert.equal(f.records.length,1);assert.equal(f.records[0].meta.state,'pending');
 await assert.rejects(f.service.inspect(user,ref),{status:403});
});
test('transport failure is recoverable and does not store provider text',async()=>{
 const f=fixture();
 f.set(async()=>{throw Error('private');});
 const result=await f.service.execute(user,ref,await f.body());
 assert.equal(result.record.state,'failed');assert(!JSON.stringify(f.records).includes('private'));
});
test('scope headers cover only the designated study routes',async()=>{
 const calls=[];
 const api=createKnowledgeClient({scope:()=>user,fetchImpl:async(path,init)=>{
  calls.push([path,init.headers['X-Research-Project-Id']]);return Response.json({ok:true});
 }});
 const root='/sessions/sid/review-discovery/mid/'+ref.version+'/';
 const doc='/research-plan-drafts/evidence-appraisal/rh-excerpt-'+ref.version;
 for(const path of [root+'trend',root+'novelty',doc,doc+'/certainty']){
  await api.get(path);await api.post(path,{});
 }
 for(const path of [doc+'/approve',doc+'/certainty?user=x',doc+'/certainty/approve',doc+'/certainty/../',root+'custom',root+'trend?user=x',root+'novelty/publish'])await assert.rejects(api.get(path));
 assert.equal(calls.length,8);assert(calls.every(([_,id])=>id==='p'));
});
