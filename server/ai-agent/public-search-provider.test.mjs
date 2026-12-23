import test from 'node:test';
import assert from 'node:assert/strict';
import {parseExaResponse,searchPublicWeb} from './public-search-provider.mjs';
import {runSmartSearch,assertWebTrace} from './smart-search-runtime.mjs';
const uri='https://example.org/statement',query='Public reporting statement';
const frame=JSON.stringify({jsonrpc:'2.0',id:1,result:{content:[{type:'text',text:'Title: Example\nURL: '+uri+'\nPublic excerpt.'}]}});
test('only bounded searches and successful public HTTPS candidates are accepted',async()=>{
 for(const raw of [frame,'event: message\ndata: '+frame+'\n\n'])assert.equal(parseExaResponse(raw)[0].url,uri);
 for(const bad of ['{}','invalid',frame.replace('https://','http://'),frame.replace('example.org','127.0.0.1'),frame.replace('result','error')])assert.throws(()=>parseExaResponse(bad));
 await assert.rejects(searchPublicWeb({query,numResults:99}));
 await assert.rejects(searchPublicWeb({query:'subject id: test',numResults:1}));
});
test('the actual OpenCode MCP search receipt must match the subsequent page and answer',async()=>{
 let n=0;const text='Evidence from the actual synthetic page.';
 const run=await runSmartSearch({tenantId:'synthetic-open-web',query,networkEnabled:true,authorize:async()=>true,authorizeNetwork:async()=>true,tokenBudget:12288,recordUsage:()=>{},
  search:async input=>{assert.deepEqual(input,{query,numResults:3});return parseExaResponse(frame);},
  readPage:async url=>{assert.equal(url,uri);return{title:'Statement',url,text,textHash:'actual-hash',coverage:'webpage-excerpt',retrievedAt:new Date().toISOString()};},
  providerCall:async(messages,tools)=>{
   n++;const base={content:'',usedMock:false,usage:{promptTokens:10,completionTokens:5,totalTokens:15}};
   if(n===1)return{...base,toolCalls:[{id:'discovery',name:'websearch',arguments:JSON.stringify({query})}]};
   if(n===2){assert(messages.at(-1).content.includes(uri));return{...base,toolCalls:[{id:'read',name:'hub_public_webfetch',arguments:JSON.stringify({url:uri})}]};}
   assert.equal(tools.length,0);
   return{...base,content:JSON.stringify({claims:[{kind:'source_fact',text:'原站选段可供逐项核对。',sourceIds:['W1'],quotes:[{sourceId:'W1',text}]}],limitations:'仅选段。'})};
  }});
 assert.deepEqual(run.tools.map(x=>x.tool),['hub_public_websearch','hub_public_webfetch']);
 assert.equal(n,3);assert.match(run.text,/原站选段/);
 const bad=structuredClone(run.runtimeEvidence.trace);bad.find(t=>t.tool==='hub_public_websearch').outputHash='forged';
 assert.throws(()=>assertWebTrace(run.tools,bad),/SMART_TOOL_TRACE_MISSING/);
});

test('only a document returned for the exact public issuer may be used for version review',async()=>{
 const {parseIssuerPage,readIssuerPage}=await import('./public-search-provider.mjs');
 const link='https://www.nice.org.uk/guidance/ng314';
 const page='# Example\nNICE guideline\nReference number: NG314\nPublished: 7 March 2023\nThis guideline covers the specified population.';
 const response=text=>JSON.stringify({id:1,jsonrpc:'2.0',result:{content:[{type:'text',text}]}});
 for(const raw of [response(page),'data: '+response('URL: '+link+'\n'+page)+'\n\n']){
  const item=parseIssuerPage(raw,link);
  assert.equal(item.via,'web_fetch_exa');assert.equal(item.url,link);assert.equal(item.coverage,'webpage-excerpt');assert.match(item.text,/NG314/);
 }
 for(const bad of [frame,'{}',response('Highlights: '+page),response(page.replace('NG314','NG111')),response('URL: https://example.org/\n'+page),response('Access Denied\n'+page),response('NICE guidance NG314')])
  assert.throws(()=>parseIssuerPage(bad,link));
 for(const url of ['http://www.nice.org.uk/guidance/ng314',link+'?token=hidden',link+'#fragment',link+'/chapter/a','https://example.org/guidance/ng314'])await assert.rejects(readIssuerPage(url));
});
