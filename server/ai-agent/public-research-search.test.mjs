import test from 'node:test';
import assert from 'node:assert/strict';
import {researchRequest,researchTool,researchRecord} from './public-research-search.mjs';
import {runSmartSearch} from './smart-search-runtime.mjs';
import {fetchPublicPage} from './public-web-fetch.mjs';

const args={condition:'depression',intervention:'acupuncture'};
const name='hub_public_trials',query='请检索针灸与抑郁症相关的公开临床注册记录，列出一项注册号与题名。';
test('index searches are explicit, limited to public terms and cannot send a free-form URL or secret',()=>{
 assert.equal(researchTool(query).function.name,name);
 assert.equal(researchTool('打开 https://example.org/ 的论文'),null);
 assert.equal(researchTool('查找论文').function.name,'hub_public_papers');
 for(const a of [{...args,site:'http://other.test'}, {...args,intervention:'user@us'}, {...args,condition:'subject 148867210'}, {...args,condition:'token=foo'}, {condition:'',intervention:''}]){
  assert.throws(()=>researchRequest(name,a));
 }
 assert.throws(()=>researchRecord(name,Buffer.from('{"studies":[]}'),researchRequest(name,args)),/SMART_NO_RECORD/);
 const record=researchRecord('hub_public_papers',Buffer.from(JSON.stringify({resultList:{result:[{source:'MED',id:'1234',title:'Synthetic article'}]}})));
 assert.equal(record.scope,'仅题名');assert.equal(record.url,'https://europepmc.org/article/MED/1234');
});
test('OpenCode uses the approved registry URL and delivers an independently sourced identifier and title',async()=>{
 const fixture={studies:[{protocolSection:{identificationModule:{nctId:'NCT00000001',briefTitle:'Unrelated record'}}},{protocolSection:{identificationModule:{nctId:'NCT00000000',briefTitle:'Synthetic public research registration on acupuncture and depression'}}}]};
 const readPage=async(url,options)=>fetchPublicPage(url,{...options,lookup:async()=>[{address:'1.1.1.1',family:4}],request:async()=>({status:200,headers:{'content-type':'application/json'},body:Buffer.from(JSON.stringify(fixture))})});
 let calls=0;
 const result=await runSmartSearch({tenantId:'synthetic-smart-registry',query,networkEnabled:true,authorize:async()=>true,authorizeNetwork:async()=>true,tokenBudget:12288,recordUsage:()=>{},readPage,providerCall:async(messages,tools)=>{
  const response={usedMock:false,usage:{promptTokens:10,completionTokens:5,totalTokens:15}};
  if(!calls++){assert.equal(tools[0].function.name,name);return{...response,content:'',toolCalls:[{id:'search',name,arguments:JSON.stringify(args)}]};}
  assert.equal(tools.length,0);
  return{...response,content:JSON.stringify({claims:[{kind:'source_fact',text:'登记题名可供核对。',sourceIds:['W1'],quotes:[{sourceId:'W1',text:'Synthetic public research registration on acupuncture and depression'}]}],limitations:'注册不代表结论。'})};
 }});
 assert.equal(calls,2);assert.equal(result.tools[0].requestedUrl,researchRequest(name,args));
 assert.match(result.text,/NCT00000000 · Synthetic public research registration on acupuncture and depression/);assert.match(result.text,/注册记录，非研究结果/);
 assert.equal(result.sources[0].url,'https://clinicaltrials.gov/study/NCT00000000');
});

const comparisonQuery='请比较两种康复方式的研究进展和证据不足，有哪些可核对的英文论文？';
const pair=['walking recovery','exercise recovery'].map((keywords,i)=>({id:'paper'+i,name:'hub_public_papers',arguments:JSON.stringify({keywords})}));
test('only a public methods comparison may batch distinct validated paper requests, once',async()=>{
 const {approveWebToolCalls}=await import('./smart-search-runtime.mjs');
 const state=()=>({indexTool:'hub_public_papers',comparePapers:true,callIds:new Set(),sources:[],searches:0});
 const first=state();
 assert.equal(approveWebToolCalls(pair,first,true).length,2);
 assert.deepEqual(first.sources.map(s=>s.id),['W1','W2']);
 assert.throws(()=>approveWebToolCalls([{...pair[0],id:'later'}],first,true));
 for(const calls of [[pair[0],{...pair[0],id:'again'}],[pair[0],{...pair[1],name:'hub_public_trials'}],[...pair,pair[0]]])
  assert.throws(()=>approveWebToolCalls(calls,state(),true));
 assert.throws(()=>approveWebToolCalls(pair,{...state(),comparePapers:false},true));
 assert.throws(()=>approveWebToolCalls(pair,state(),false));
});
for(const partial of [false,true])test(partial?'a missing record is explicit, the other paper still has an actual receipt':'a comparison records both approved reads and presents a repeated study once',async()=>{
 let calls=0;
 const readPage=async(url,o)=>o.readRecord(Buffer.from(JSON.stringify({resultList:{result:partial&&url.includes('exercise')?[]:[{source:'MED',id:'1234',title:'Synthetic walking recovery study',abstractText:'Specific measurement was discussed in this study.'}]}})));
 const result=await runSmartSearch({tenantId:'synthetic-public-comparison',query:comparisonQuery,networkEnabled:true,authorize:async()=>true,authorizeNetwork:async()=>true,tokenBudget:12288,recordUsage:()=>{},readPage,providerCall:async(messages,tools)=>{
  const response={usedMock:false,usage:{promptTokens:10,completionTokens:5,totalTokens:15}};
  if(!calls++)return{...response,content:'',toolCalls:pair};
  assert.equal(tools.length,0);
  assert.equal(JSON.parse(messages.at(-1).content).sources.length,1);
  return{...response,content:JSON.stringify({claims:[{kind:'source_fact',text:'检索到一篇论文。',sourceIds:['W1'],quotes:[{sourceId:'W1',text:'Synthetic walking recovery study'}]}],limitations:'不能直接比较。'})};
 }});
 assert.equal(result.tools.length,2);assert.equal(result.sources.filter(s=>s.text).length,1);
 if(partial){assert.equal(result.validation.status,'partial');assert(result.tools.some(s=>s.status==='failed'));}else assert.equal(result.sources.length,1);
});
