import test from 'node:test';
import assert from 'node:assert/strict';
import {createServiceMonitor,readResearchRoute} from './probes.mjs';
import {createGovernanceSystem,projectServiceStates} from './service.mjs';
import {createGovernanceSystemClient} from '../../src/governance-system-session.js';

const env={HUB_MAIL_MODE:'smtp-registration',SMTP_HOST:'smtp.example.test',SMTP_PORT:'587',SMTP_USER:'admin',SMTP_PASS:'PRIVATE',SMTP_FROM:'notify@example.test',
 KB_DOC_PARSER_URL:'http://parser.test:8200',HUB_EMBEDDING_MODE:'service',KB_EMBED_URL:'https://vector.test/base/',
 HUB_PAID_AI_ENABLED:'true',DEEPSEEK_API_KEY:'PRIVATE'};
const actor={tenantId:'tenant',accountId:'admin',authVersion:3,role:'tenant_admin'};
const account={...actor,id:'admin',isTenantAdmin:true,status:'active',tenant:{status:'active'}};
function controller(readState,{accountRead=()=>account,now=()=>new Date()}={}){
 let active=false;
 return createGovernanceSystem({tenantId:actor.tenantId,readState:options=>{assert(!active);return readState(options);},now,
  async transact(fn){active=true;try{return await fn({account:{findFirst:accountRead}});}finally{active=false;}}});
}
const route={provider:'deepseek',model:'deepseek-v4-pro',secretRef:'DEEPSEEK_API_KEY'};
const readRoute=async()=>route;
const vector={ok:true,model:'BAAI/bge-small-zh-v1.5',dim:512};
const okResponse=url=>Response.json(url.endsWith('/models')?{data:[{id:'deepseek-v4-pro'}]}:url.includes('vector')?vector:{ok:true});
const smtp=()=>({verify:async()=>true,close(){}});
test('verified actor + five live checks, no email envelope or generation and secrets kept out of status',async()=>{
 const calls=[];let close=0,mail;
 const monitor=createServiceMonitor({readRoute,env,fetchImpl:async(url,init)=>{calls.push({url,init});return okResponse(url);},
  transportFactory:options=>{mail=options;return {...smtp(),close(){close++;}};}});
 const service=controller(monitor);
 const client=createGovernanceSystemClient({fetchImpl:async(url,init)=>{
  assert.equal(url,'/api/governance-system/status?refresh=1');assert.equal(init.method,'GET');
  return Response.json(await service.status(actor,{refresh:'1'}));
 }});
 const body=await client.status({refresh:true});
 assert.equal(close,1);assert.equal(mail.auth,undefined);assert.equal(mail.requireTLS,true);
 assert.equal(mail.secure,false);assert.equal(mail.port,587);
 assert.deepEqual(calls.map(x=>x.url),['http://parser.test:8200/health','https://vector.test/base/health','https://api.deepseek.com/models']);
 for(const {url,init} of calls){
  assert.equal(init.method,'GET');assert.equal(init.body,undefined);assert.equal(init.redirect,'error');
  assert.equal(init.headers.Authorization,url.endsWith('/models')?'Bearer PRIVATE':undefined);
 }
 assert.equal(body.services.length,5);
 assert(body.services.every(v=>v.check.status==='passed'&&Date.parse(v.check.checkedAt)<=Date.parse(body.observedAt)));
 assert(!/PRIVATE|admin|test:|https?:|smtp\.example|deepseek/i.test(JSON.stringify(body)));
});
test('coalesces overlapping manual and scheduled reads and bounds their frequency across sessions',async()=>{
 let calls=0,time=Date.now();
 const read=createServiceMonitor({readRoute,env,clock:()=>time,transportFactory:smtp,fetchImpl:async url=>{calls++;return okResponse(url);}});
 await Promise.all([read(),read({refresh:true}),read({refresh:true})]);
 assert.equal(calls,3);time+=14000;assert.equal((await read({refresh:true})).retryAfterMs,1000);
 assert.equal(calls,3);time+=1000;await read();assert.equal(calls,3);
 await read({refresh:true});assert.equal(calls,6);
 time+=60000;await read();assert.equal(calls,9);
});
test('disabled AI, keyword retrieval and missing endpoints do not touch the network',async()=>{
 let calls=0;
 const monitor=createServiceMonitor({readRoute,env:{...env,HUB_PAID_AI_ENABLED:'false',HUB_MAIL_MODE:'disabled',KB_DOC_PARSER_URL:'',HUB_EMBEDDING_MODE:'keyword-only'},
  fetchImpl:()=>calls++,transportFactory:()=>calls++});
 const result=await controller(monitor).status(actor);
 assert.equal(calls,0);
 assert(result.services.slice(1).every(x=>x.configuration==='missing'&&x.check.status==='unknown'&&x.check.checkedAt));
});
test('independent timeouts, denied models, bad JSON and connection errors remain redacted',async()=>{
 let aborted=false;
 const read=createServiceMonitor({readRoute,env,timeoutMs:25,transportFactory:()=>{throw Error('PRIVATE');},fetchImpl:(url,{signal})=>{
  if(url.includes('parser'))return new Promise(()=>{signal.addEventListener('abort',()=>{aborted=true;});});
  if(url.includes('vector'))return new Response('PRIVATE');
  return new Response('PRIVATE',{status:401});
 }});
 const result=await controller(read).status(actor);
 assert(aborted);assert.deepEqual(result.services.map(x=>x.check.reason),[undefined,'connection','timeout','invalid','denied']);
 assert(!JSON.stringify(result).includes('PRIVATE'));
});
test('strict query and a new authority check after probes even on permission loss',async()=>{
 let reads=0,checks=0;
 const service=controller(async()=>{reads++;return {};},{accountRead:()=>++checks===1?account:null});
 for(const bad of [{refresh:'0'},{refresh:['1']},{url:'https://other.test'},{refresh:'1',tenant:'t'}])await assert.rejects(service.status(actor,bad),{status:400});
 await assert.rejects(service.status({...actor,tenantId:'other'},{refresh:'1'}),{status:403});assert.equal(reads,0);
 await assert.rejects(service.status(actor,{refresh:'1'}),{status:403});assert.equal(reads,1);assert.equal(checks,2);
});
test('stale, invalid and unhealthy responses cannot show green or raw details',async()=>{
 const before=new Date(Date.now()-130000).toISOString();
 const v=projectServiceStates({ai:{configured:true,check:{checkedAt:before,status:'passed'}}}).at(-1);
 assert.equal(v.check.status,'unknown');assert.equal(v.check.reason,'stale');
 let tries=0;
 const read=createServiceMonitor({readRoute,env:{...env,KB_DOC_PARSER_URL:'http://user:pass@parser.test',HUB_MAIL_MODE:'capture',HUB_CAPTURE_SMTP_PORT:'19506'},
  fetchImpl:async url=>{tries++;return url.endsWith('/models')?Response.json({data:[]}):Response.json({ok:false});},transportFactory:smtp});
 const snapshot=await read();assert.equal(tries,2);
 assert.equal(snapshot.parser.check.status,'failed');assert.equal(snapshot.ai.check.status,'failed');
 assert.equal(snapshot.vector.check.status,'failed');assert.equal(snapshot.email.check.reason,'capture');
});
test('vector metadata and the active target model must match exactly',async()=>{
 for(const [body,reason] of [[{ok:true},'invalid'],[{...vector,dim:768},'mismatch'],[{...vector,model:'other'},'mismatch'],[{...vector,dim:'512'},'invalid']]){
  const monitor=createServiceMonitor({readRoute,env,transportFactory:smtp,fetchImpl:async url=>url.includes('vector')?Response.json(body):
   url.endsWith('/models')?Response.json({data:[{id:route.model+'-other'}]}):okResponse(url)});
  const response=await controller(monitor).status(actor);
  assert.equal(response.services[3].check.reason,reason);
  assert.equal(response.services[4].check.reason,'mismatch');
  assert(!JSON.stringify(response).includes(route.model));
 }
});
test('missing, disallowed and timed out routes never dispatch provider requests',async()=>{
 let count=0;
 const config={HUB_PAID_AI_ENABLED:'true',DEEPSEEK_API_KEY:'PRIVATE',SMTP_PASS:'PRIVATE'};
 for(const [candidate,reason] of [[null,'disabled'],[{...route,provider:'other'},'mismatch'],[{...route,baseUrl:'https://other.test'},'mismatch'],
   [{...route,secretRef:'SMTP_PASS'},'mismatch'],[{...route,secretRef:'DEEPSEEK_OTHER_API_KEY'},'disabled']]){
  const read=createServiceMonitor({env:config,readRoute:async()=>candidate,fetchImpl:()=>count++});
  assert.equal((await read()).ai.check.reason,reason);
 }
 let resolve;
 const read=createServiceMonitor({env:config,timeoutMs:10,readRoute:()=>new Promise(r=>resolve=r),fetchImpl:()=>count++});
 assert.equal((await read()).ai.check.reason,'timeout');resolve(route);
 await new Promise(r=>setImmediate(r));assert.equal(count,0);
});
test('only tenant active research agent with search capability resolves a model',async()=>{
 let active=false,tools=[],calls=0;
 const tx={agent:{findFirst:async({where})=>{
  assert.deepEqual(where,{id:'t-kb-research',tenantId:'t',status:'active',type:'research'});return active?{id:where.id}:null;
 }},agentConfig:{findFirst:async({where,orderBy})=>{
  assert.deepEqual(where,{tenantId:'t',agentId:'t-kb-research',active:true,archivedAt:null});assert.equal(orderBy.version,'desc');
  return {model:route,tools};
 }}};
 const read=()=>readResearchRoute(tx,'t',()=>async(db,tenantId,model)=>{calls++;assert.equal(db,tx);assert.equal(tenantId,'t');return model;});
 assert.equal(await read(),null);active=true;assert.equal(await read(),null);tools=['knowledge.search'];
 assert.equal(await read(),route);assert.equal(calls,1);
});
