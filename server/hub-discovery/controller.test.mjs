import test from 'node:test';import assert from 'node:assert/strict';import {createHubDiscoveryController} from './controller.mjs';
const origin='https://example.org',res={setHeader(){}};
function fixture(){const paths=[],calls=[],n=Object.fromEntries(['Controller','Param','Query','Req','Body','Res','SetMetadata'].map(k=>[k,()=>()=>{}]));for(const k of ['Get','Put'])n[k]=p=>()=>paths.push(k+' '+p);n.HttpException=class extends Error{constructor(body,status){super(body.message);this.status=status;this.code=body.code;}};const service=new Proxy({},{get:(_,name)=>(...args)=>{calls.push({name,args});return{ok:true};}});const C=createHubDiscoveryController({require:()=>n,service,origin,readPrincipal:async()=>({accountId:'server-account'})});return{c:new C(),calls,paths};}
test('registers public reads, own follows, and complete versioned governance surface',async()=>{const f=fixture();assert(f.paths.includes('Get opportunities'));assert(f.paths.includes('Put discovery-admin/related-studies/:id'));await f.c.opportunities('hub',{}, {},res);assert.equal(f.calls[0].args[3].accountId,'server-account');});
test('mutations reject cross-origin and missing request marker before invoking service',async()=>{const f=fixture(),body={followed:true};await assert.rejects(f.c.followOpportunity('hub','id',{headers:{origin:'https://evil.invalid','content-type':'application/json'},query:{}},body,res),{status:403});assert.equal(f.calls.length,0);await assert.rejects(f.c.followOpportunity('hub','id',{headers:{origin,'content-type':'application/json'},query:{}},body,res),{status:403});await f.c.followOpportunity('hub','id',{headers:{origin,'content-type':'application/json','x-researchhub-request':'session-v1'},query:{},user:{accountId:'server-account'}},body,res);assert.equal(f.calls[0].name,'follow');});
test('study search is an authenticated maintenance read using only server principal',async()=>{
 const f=fixture(),user={accountId:'admin'};
 assert.ok(f.paths.includes('Get discovery-admin/study-options'));
 await f.c.studyOptions('hub',{q:'针灸'},{user},res);
 assert.deepEqual(f.calls,[{name:'studyOptions',args:['hub',{q:'针灸'},user]}]);
});
