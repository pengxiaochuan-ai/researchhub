import test from 'node:test';
import assert from 'node:assert/strict';
import {createGuideVectors} from './guide-vectors.mjs';

const url='http://researchhub-embed:8199';
const result=embeddings=>Response.json({dim:2,embeddings});
const topics=Array.from({length:7},(_,n)=>({id:'k'+n,text:'功能'+n}));
const query='怎样配置访视？';

test('static guides warm once, queries are never cached, scores use cosine and return five authorized topics',async()=>{
 const calls=[];
 const vectors=createGuideVectors({url:url+'/',dimension:2,fetchImpl:async(endpoint,options)=>{
  assert.equal(endpoint,url+'/embed');
  assert.equal(options.redirect,'error');
  const {texts,is_query}=JSON.parse(options.body);
  calls.push({texts,is_query});
  if(is_query)return result([[2,0]]);
  return result(texts.map(t=>[10,6-Number(t.slice(-1))]));
 }});
 const [warm,first,second]=await Promise.all([vectors.warm(topics),vectors(query,topics),vectors(query,topics.slice(1))]);
 assert.equal(warm,true);
 assert.equal(calls.filter(c=>!c.is_query).length,1);
 assert.deepEqual(calls.filter(c=>c.is_query).map(c=>c.texts),[[query],[query]]);
 assert.deepEqual(first.map(x=>x.id),['k6','k5','k4','k3','k2']);
 assert.deepEqual(second,first);
 assert.equal(first[0].score,1);
 assert(Math.abs(first[1].score-10/Math.sqrt(101))<1e-9);
 const restricted=await vectors(query,[topics[0]]);
 assert.deepEqual(restricted.map(x=>x.id),['k0']);
 assert.equal(calls.length,4);
 await vectors(query,[{id:'k0',text:'新版功能0'}]);
 assert.deepEqual(calls[4].texts,['新版功能0']);
});

test('bad endpoint, malformed vectors, partial batches and service errors cannot produce partial rankings',async()=>{
 for(const endpoint of [null,'file:///secret','http://user:pass@host','https://host?redirect=1']){
  let attempted=false;
  const vectors=createGuideVectors({url:endpoint,fetchImpl:async()=>{attempted=true}});
  assert.deepEqual(await vectors(query,topics),[]);
  assert.equal(attempted,false);
 }
 for(const response of [()=>new Response(null,{status:503}),()=>new Response('bad json'),
  ()=>result([[1,0]]),()=>result([[1,0],[0,0]]),()=>result([[1,'2'],[1,0]]),()=>result([[1,2],[1]]),
  ()=>Response.json({dim:3,embeddings:[[1,2],[1,2]]})]){
  const vectors=createGuideVectors({url,dimension:2,fetchImpl:async()=>response()});
  assert.deepEqual(await vectors(query,topics.slice(0,2)),[]);
 }
});

test('timeout aborts work and a failed index can be rebuilt',async()=>{
 let attempts=0;
 const vectors=createGuideVectors({url,dimension:2,timeoutMs:30,fetchImpl:async(_,options)=>{
  if(++attempts===1)return new Promise((_,reject)=>options.signal.addEventListener('abort',()=>reject(new Error('timeout')),{once:true}));
  return result(JSON.parse(options.body).texts.map(()=>[1,0]));
 }});
 assert.deepEqual(await vectors('',topics),[]);
 assert.deepEqual(await vectors(query,[]),[]);
 assert.equal(attempts,0);
 assert.deepEqual(await vectors(query,topics),[]);
 assert.deepEqual((await vectors(query,topics)).map(x=>x.id),['k0','k1','k2','k3','k4']);
 assert.equal(attempts,3);
});

test('batches keep text/id associations across length sorting and fail closed on invalid query vectors',async()=>{
 const corpus=Array.from({length:48},(_,i)=>({id:'guide-'+i,text:'步骤'.repeat(48-i)}));
 const batches=[];
 let badQuery=true;
 const vectors=createGuideVectors({url,dimension:2,fetchImpl:async(_,options)=>{
  const {texts,is_query}=JSON.parse(options.body);
  if(is_query)return result([badQuery?[0,0]:[1,0]]);
  batches.push(texts.length);
  return result(texts.map(text=>[1,Math.abs(text.length-40)]));
 }});
 assert.deepEqual(await vectors(query,corpus),[]);
 badQuery=false;
 const [best]=await vectors(query,corpus);
 assert.deepEqual(best,{id:'guide-28',score:1});
 assert.deepEqual(batches,[32,16]);
});
