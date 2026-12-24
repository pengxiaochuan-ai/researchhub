import test from 'node:test';import assert from 'node:assert/strict';
import {guideRecoverySources,approveWebToolCalls,canonicalToolResults,modelTokenBound,fitModelTranscript,smartModelStep,assertWebTrace,runSmartSearch} from './smart-search-runtime.mjs';
import {readFile} from 'node:fs/promises';import {fileURLToPath} from 'node:url';
const search=(query='acupuncture depression')=>({id:'search1',name:'websearch',arguments:JSON.stringify({query,numResults:3})});
test('only bounded public search and discovered HTTPS reads can leave runtime',()=>{
 const state={sources:[],searches:0,reads:0,callIds:new Set()};
 assert.equal(approveWebToolCalls([search()],state,true)[0].function.name,'websearch');
 assert.throws(()=>approveWebToolCalls([search()],state,true));
 assert.throws(()=>approveWebToolCalls([{...search(),id:'s2',name:'bash'}],state,true));
 assert.throws(()=>approveWebToolCalls([{...search('owner@example.org'),id:'s3'}],state,true));
 assert.throws(()=>approveWebToolCalls([{id:'r1',name:'hub_public_webfetch',arguments:'{"url":"https://example.org/"}'}],state,true));
 state.sources.push({id:'W1',url:'https://example.org/',text:'public'});
 assert.equal(approveWebToolCalls([{id:'r1',name:'hub_public_webfetch',arguments:'{"url":"https://example.org/"}'}],state,true)[0].function.name,'hub_public_webfetch');
 assert.throws(()=>approveWebToolCalls([{...search(),id:'s4'}],state,false));
});
test('canonical transcript ignores harness instructions and binds actual call IDs',()=>{
 const state={sources:[],tools:[],readResults:new Map(),pending:[{id:'s',name:'websearch',arguments:'{"query":"depression"}'}]};
 const result=canonicalToolResults([{role:'system',content:'private cwd secret'}, {role:'tool',tool_call_id:'s',content:'Title: Official\nURL: https://example.org/page\npublic snippet'}],state);
 assert.equal(result.length,1);assert.equal(JSON.parse(result[0].content).sources[0].id,'W1');
 assert(!JSON.stringify(result).includes('private cwd'));
 assert.throws(()=>canonicalToolResults([{role:'tool',tool_call_id:'other',content:'fake'}],{...state,pending:[{id:'s',name:'websearch'}]}));
});
test('business reservation bounds cumulative model budget before dispatch',()=>{
 assert(modelTokenBound([{role:'user',content:'x'}],[])>1536);
 assert(modelTokenBound([{role:'user',content:'中'.repeat(100)}],[])>modelTokenBound([{role:'user',content:'a'.repeat(100)}],[]));
});
test('compact excerpt views fit the existing reservation without changing question, source IDs or stored evidence',()=>{
 const original=[{role:'system',content:'policy'},{role:'user',content:'用户原始问题'},{role:'tool',tool_call_id:'r',content:JSON.stringify({source:{id:'W1',url:'https://example.org/',title:'Official',coverage:'webpage-excerpt',text:'Public text '.repeat(700),textHash:'original'}})}],copy=structuredClone(original);
 const fitted=fitModelTranscript(original,[],3032,12288);assert(3032+modelTokenBound(fitted,[])<=12288);assert.equal(fitted[1].content,original[1].content);const s=JSON.parse(fitted[2].content).source;assert.equal(s.id,'W1');assert.equal(s.truncated,true);assert(s.text.length>=512);assert.deepEqual(original,copy);
});
test('after the read batch fixed synthesis has no tools and no repeated harness/tool history',()=>{
 const state={sources:[{id:'W1',coverage:'webpage-excerpt',text:'actual page'},{id:'W2',coverage:'search-snippet',text:'only snippet'}],readResults:new Map([['r1',{}],['r2',{}]])};
 const step=smartModelStep('compare public sources',[{role:'system',content:'old'},{role:'assistant',content:'not evidence'}],state,true);assert.deepEqual(step.tools,[]);assert.deepEqual(step.messages.map(m=>m.role),['system','user']);assert(!JSON.stringify(step.messages).includes('not evidence'));assert.equal(JSON.parse(step.messages[1].content).sources[1].coverage,'search-snippet');
});
test('actual trace must match approved query, output hash and reader URL, not just call IDs',()=>{
 const tools=[{tool:'websearch',callId:'s',query:'public topic',outputHash:'h'},{tool:'hub_public_webfetch',callId:'r',requestedUrl:'https://example.org/'}],trace=[{tool:'websearch',callId:'s',status:'completed',input:{query:'public topic'},outputHash:'h',metadata:{provider:'exa'}},{tool:'hub_public_webfetch',callId:'r',status:'completed',input:{url:'https://example.org/'}}];
 assert.doesNotThrow(()=>assertWebTrace(tools,trace));
 for(const mutate of [t=>{t[0].input.query='other';},t=>{t[0].outputHash='forged';},t=>{t[1].input.url='https://other.org/';}]){const altered=structuredClone(trace);mutate(altered);assert.throws(()=>assertWebTrace(tools,altered));}
});
// Synthetic harness exercises failure semantics without external HTTP or billing.
function fakeHarness(){return async({paths})=>{
 const c=JSON.parse(await readFile(paths.configPath,'utf8')),endpoint=c.providers.deepseek.settings;
 return{stop:async()=>{},client:{createSession:async()=>({id:'synthetic'}),listMessages:async()=>[],sendMessage:async()=>{
  const transcript=[];for(let step=0;step<4;step++){
   const r=await fetch(endpoint.baseURL+'/chat/completions',{method:'POST',headers:{authorization:'Bearer '+paths.providerCapability},body:JSON.stringify({messages:transcript})});if(!r.ok)throw Error('harness-failure');
   const value=await r.json(),message=value.choices[0].message;transcript.push(message);
   if(!message.tool_calls?.length)return{info:{},parts:[{type:'text',text:message.content}]};
   for(const call of message.tool_calls)transcript.push({role:'tool',tool_call_id:call.id,content:'Title: Official\nURL: https://example.org/page\nPublic research summary.'});
  }throw Error('harness-limit');
 }}};
};}
test('known usage is recorded once before later Provider failure, validation rejection or revocation',async()=>{
 for(const reason of ['provider','validation','revoke']){
  let calls=0,current=true;const recorded=[],failure=Error('real-provider-failure');
  await assert.rejects(runSmartSearch({root:fileURLToPath(new URL('../../',import.meta.url)),tenantId:'synthetic-smart-failure-'+reason,query:'public topic',networkEnabled:true,authorize:async()=>current,authorizeNetwork:async()=>true,tokenBudget:30000,startRuntime:fakeHarness(),recordUsage:r=>recorded.push(r.usage.totalTokens),providerCall:async()=>{
   calls++;if(calls===2&&reason==='provider')throw failure;if(reason==='revoke')current=false;
   return{content:calls===1?'':JSON.stringify({answer:'forged',sourceIds:['W999'],limitations:'unknown'}),toolCalls:calls===1?[search()]:[],usedMock:false,usage:{promptTokens:10,completionTokens:5,totalTokens:15}};
  }}));
  assert.deepEqual(recorded,reason==='validation'?[15,15]:[15]);assert.equal(calls,reason==='revoke'?1:2);
 }
});
test('a recoverable unread page is not source evidence and preserves its actual failure',()=>{
 const failure={sourceId:'W2',url:'https://example.org/missing',code:'WEB_HTTP_403',hash:'failed-read-hash'},state={pending:[{id:'bad',name:'hub_public_webfetch',arguments:'{}'}],sources:[],tools:[],readResults:new Map(),readFailures:new Map([['bad',failure]])};
 const result=canonicalToolResults([{role:'tool',tool_call_id:'bad',content:JSON.stringify({failure})}],state);assert.equal(JSON.parse(result[0].content).unavailableSource.code,'WEB_HTTP_403');assert.equal(state.sources.length,0);
});
test('actual isolated OpenCode completes two reads and partial fixed synthesis without a second external phase',{timeout:60000},async()=>{
 const recorded=[];let calls=0,reads=0;
 const result=await runSmartSearch({root:fileURLToPath(new URL('../../',import.meta.url)),tenantId:'synthetic-smart-partial',query:'读取 https://example.org/good 与 https://example.org/blocked 并比较来源',networkEnabled:true,authorize:async()=>true,authorizeNetwork:async()=>true,tokenBudget:12288,recordUsage:r=>recorded.push(r.usage.totalTokens),readPage:async(url,options)=>{
  await options.authorize();reads++;if(url.endsWith('/blocked'))throw Object.assign(Error('WEB_HTTP_403'),{code:'WEB_HTTP_403'});return{url,title:'Synthetic public fixture',text:'Synthetic public evidence for transport testing only.',coverage:'webpage-excerpt',retrievedAt:new Date().toISOString(),textHash:'synthetic-page-hash'};
 },providerCall:async(messages,tools)=>{
  calls++;if(calls===1)return{content:'',toolCalls:[{id:'good',name:'hub_public_webfetch',arguments:'{"url":"https://example.org/good"}'},{id:'blocked',name:'hub_public_webfetch',arguments:'{"url":"https://example.org/blocked"}'}],usedMock:false,usage:{promptTokens:10,completionTokens:5,totalTokens:15}};
  assert.deepEqual(tools,[]);assert.equal(messages.length,2);const input=JSON.parse(messages[1].content);assert.equal(input.sources.length,1);assert.equal(input.unavailableSources.length,1);
  return{content:JSON.stringify({claims:[{kind:'source_fact',text:'仅能说明已读取来源。',sourceIds:['W1'],quotes:[{sourceId:'W1',text:'Synthetic public evidence for transport testing only.'}]}],limitations:'另一页未读，不能完整比较。'}),toolCalls:[],usedMock:false,usage:{promptTokens:10,completionTokens:5,totalTokens:15}};
 }});
 assert.equal(calls,2);assert.equal(reads,2);assert.deepEqual(recorded,[15,15]);assert.equal(result.validation.status,'partial');assert(result.text.includes('https://example.org/blocked'));assert.equal(result.tools.filter(t=>t.status==='failed').length,1);
});
test('no source proof or missing business reservation cannot become a successful web run',async()=>{
 let calls=0;await assert.rejects(runSmartSearch({root:fileURLToPath(new URL('../../',import.meta.url)),tenantId:'synthetic-smart-no-reserve',query:'public topic',networkEnabled:true,authorize:async()=>true,authorizeNetwork:async()=>true,tokenBudget:undefined,startRuntime:fakeHarness(),recordUsage:()=>{},providerCall:async()=>{calls++;}}),/SMART_RESERVATION_LIMIT/);assert.equal(calls,0);
});
test('a new fixed-source run cannot accept the old free-form answer without paragraph grounding',async()=>{
 const recorded=[];
 await assert.rejects(runSmartSearch({root:fileURLToPath(new URL('../../',import.meta.url)),tenantId:'synthetic-grounding-no-fallback',query:'解释固定来源',sources:[{id:'W1',url:'https://example.org/',title:'Public source',text:'A real public research excerpt.',coverage:'webpage-excerpt'}],networkEnabled:false,authorize:async()=>true,authorizeNetwork:async()=>{throw Error('must not network');},tokenBudget:30000,startRuntime:fakeHarness(),recordUsage:r=>recorded.push(r.usage.totalTokens),providerCall:async()=>({content:JSON.stringify({answer:'随意概括。[W1]',sourceIds:['W1'],limitations:'固定选段'}),toolCalls:[],usedMock:false,usage:{promptTokens:10,completionTokens:5,totalTokens:15}})}),/SMART_OUTPUT_INVALID/);
 assert.deepEqual(recorded,[15]);
});

test('read-only releases use a temporary workspace and remove the bridge even on startup failure',async()=>{
 let workspace;
 await assert.rejects(runSmartSearch({
  root:'/readonly',tenantId:'synthetic-cleanup',query:'public topic',networkEnabled:true,
  authorize:async()=>true,authorizeNetwork:async()=>true,
  startRuntime:async({paths})=>{
   workspace=paths.workspace;
   assert.match(workspace,/researchhub-smart-search-/);
   assert.match(await readFile(workspace+'/public-bridge.json','utf8'),/127\.0\.0\.1/);
   throw Error('synthetic startup failure');
  },
 }),/synthetic startup failure/);
 await assert.rejects(readFile(workspace+'/public-bridge.json'),{code:'ENOENT'});
});

test('a failed first guide batch can read a discovered issuer chapter once and retains both receipts',{timeout:60000},async()=>{
 const root='https://www.nice.org.uk/guidance/ng4321',chapter=root+'/chapter/Recommendations';
 const text='This synthetic fixture is a guideline chapter.',recorded=[],reads=[];
 const candidates=[root,chapter,'https://example.org/unrelated'].map(url=>({url,title:'Synthetic guide',coverage:'search-snippet',text:'Search snippet only'}));
 const read=(id,url)=>({id,name:'hub_public_webfetch',arguments:JSON.stringify({url})});
 const result=await runSmartSearch({root:fileURLToPath(new URL('../../',import.meta.url)),tenantId:'synthetic-guidance',
  query:'检索公开指南的适用范围和替代版本',networkEnabled:true,authorize:async()=>true,authorizeNetwork:async()=>true,
  tokenBudget:12288,recordUsage:r=>recorded.push(r.usage.totalTokens),search:async()=>candidates,
  readPage:async(url,options)=>{
   await options.authorize();reads.push(url);
   if(url===root)throw Error('WEB_HTTP_503');
   assert.equal(url,chapter);
   return {url,title:'Synthetic guide',text,coverage:'webpage-excerpt',textHash:'fixture-hash'};
  },providerCall:async(messages,tools)=>{
   const call={content:'',usedMock:false,usage:{promptTokens:10,completionTokens:5,totalTokens:15}};
   if(recorded.length===0)return {...call,toolCalls:[search('synthetic guidance')]};
   if(recorded.length===1)return {...call,toolCalls:[read('bad',root)]};
   if(recorded.length===2){
    assert.deepEqual(tools.map(t=>t.function.name),['hub_public_webfetch']);
    assert.deepEqual(JSON.parse(messages.at(-1).content).sources.map(s=>s.url),[chapter]);
    return {...call,toolCalls:[read('good',chapter)]};
   }
   assert.deepEqual(tools,[]);
   const input=JSON.parse(messages.at(-1).content);
   assert.deepEqual(input.sources.map(s=>s.url),[chapter]);
   assert.equal(input.unavailableSources[0].code,'WEB_HTTP_503');
   const id=input.sources[0].id;
   return {...call,toolCalls:[],content:JSON.stringify({claims:[{kind:'source_fact',text:'仅核对到章节。',sourceIds:[id],quotes:[{sourceId:id,text}]}],limitations:'概览未读'})};
  }});
 assert.deepEqual(reads,[root,chapter]);
 assert.deepEqual(recorded,[15,15,15,15]);
 assert.deepEqual(result.tools.map(t=>t.status),['completed','failed','completed']);
 assert.equal(result.validation.status,'partial');
});

test('guide recovery keeps only discovered publisher pages and cannot restart or exceed existing limits',()=>{
 const base='https://www.nice.org.uk/guidance/ng5432',chapter=base+'/chapter/Recommendations';
 const urls=[base,chapter,base+'/evidence/download.pdf',base.replace('.uk/','.uk.example/')];
 const state={guide:true,sources:[...urls,base.replace('5432','5433')].map(url=>({url})),reads:1,
  tools:[{status:'completed',tool:'hub_public_websearch',urls}],callIds:new Set(),
  readResults:new Map(),readFailures:new Map([['first',{url:base}]])};
 assert.deepEqual(guideRecoverySources(state,3),[{url:chapter}]);
 assert.deepEqual(guideRecoverySources(state,4),[]);
 for(const change of [{guide:false},{reads:4},{recoveryUrls:new Set()},{readResults:new Map([['ok',{}]])},{tools:[]}]){
  assert.deepEqual(guideRecoverySources({...state,...change},2),[]);
 }
 state.recoveryUrls=new Set([chapter]);
 const call=(url,id='read')=>({id,name:'hub_public_webfetch',arguments:JSON.stringify({url})});
 for(const calls of [[search()],[call(base)],[call(urls[3])],[call(chapter),call(chapter,'twice')]]){
  assert.throws(()=>approveWebToolCalls(calls,structuredClone(state),true),/SMART_TOOL_DENIED/);
 }
 assert.throws(()=>approveWebToolCalls([call(chapter)],state,false),/SMART_TOOL_DENIED/);
});

test('discovery stays inside the same reservation for two search results pages, then synthesizes from the actual reads only',()=>{
 const query='比较两种社区筛查方法，研究进展如何，有哪些证据不足？';
 const sources=Array.from({length:10},(_,i)=>({id:'W'+(i+1),url:'https://example.org/'+i+'/article',coverage:'search-snippet',title:'公共卫生比较研究'.repeat(12),text:'候选摘要'.repeat(120)}));
 const state={sources,readResults:new Map(),readFailures:new Map(),searches:2};
 const original=structuredClone(sources);
 const step=smartModelStep(query,[{role:'assistant',content:'old tool transcripts'.repeat(560)}],state,true);
 const messages=fitModelTranscript(step.messages,step.tools,1156,12288), offered=JSON.parse(messages.at(-1).content);
 assert.deepEqual(step.tools.map(t=>t.function.name),['hub_public_webfetch']);
 assert.equal(offered.question,query);assert.deepEqual(offered.sources.map(s=>s.url),sources.map(s=>s.url));
 assert(1156+modelTokenBound(messages,step.tools)<=12288);
 assert.deepEqual(sources,original);
 for(const s of sources.slice(0,2)){s.coverage='webpage-excerpt';s.text='实际读到的论文选段。'.repeat(300);state.readResults.set(s.id,s);}
 const last=smartModelStep(query,messages,state,true);
 const final=fitModelTranscript(last.messages,last.tools,3810,12288);
 assert(3810+modelTokenBound(final,[])<=12288);
 const read=JSON.parse(final.at(-1).content).sources;
 assert.deepEqual(read.map(s=>s.id),['W1','W2']);assert(read.every(s=>s.truncated&&s.text&&sources.find(x=>x.id===s.id).text.startsWith(s.text)));
});

test('two article slots cannot enlarge a single synthesis request into repeats',()=>{
 const prepare=()=>({indexTool:'hub_public_papers',synthesis:true,comparePapers:true,sources:[],reads:0,searches:0,callIds:new Set()});
 const request=(keywords,id)=>({id,name:'hub_public_papers',arguments:JSON.stringify({keywords})});
 const calls=[request('physical activity rehabilitation','one'),request('Physical Activity Rehabilitation','two')];
 assert.throws(()=>approveWebToolCalls(calls,prepare(),true),/SMART_TOOL_DENIED/);
 const state=prepare(),pair=approveWebToolCalls([calls[0],request('exercise daily function','three')],state,true);
 assert.equal(pair.length,2);
 assert.throws(()=>approveWebToolCalls([request('exercise daily function','more')],state,true));
 const final=smartModelStep('运动对健康的研究现状如何？能提出什么创新方向？',[],{...state,readResults:new Map([['a',{}]])},true);
 assert.deepEqual(final.tools,[]);
 assert.match(final.messages[0].content,/推翻假设/);
});

test('paper synthesis shrinks to complete sentence choices and never sends unseen or partial sentences',()=>{
 const source={id:'W1',kind:'public-research-record',url:'https://example.org/paper',title:'A trial',coverage:'webpage-excerpt',
  text:'A trial\n'+Array.from({length:14},(_,i)=>'Functional outcomes were assessed in group '+i+' after the intervention.').join(' ')};
 const state={indexTool:'hub_public_papers',synthesis:true,sources:[source],readResults:new Map([['one',source]])};
 const step=smartModelStep('研究进展如何？',[],state,true);
 const view=m=>JSON.parse(m.at(-1).content).sources[0];
 const full=fitModelTranscript(step.messages,[],0,12288);
 const limit=modelTokenBound(full,[])-30;
 const compact=fitModelTranscript(step.messages,[],0,limit);
 assert(modelTokenBound(compact,[])<=limit);
 assert(view(compact).choices.length>0&&view(compact).choices.length<view(full).choices.length);
 assert(view(compact).truncated&&!view(compact).text);
 assert(view(compact).choices.every(c=>source.text.replace(/\d+/g,'◇').includes(c.text)&&c.text.endsWith('.')));
 assert(view(full).choices.every(c=>c.text.includes('◇')&&!/\d/.test(c.text)));
 assert.match(step.messages[0].content,/不显著/);
 assert.match(step.messages[0].content,/简体中文/);
 assert.match(step.messages[0].content,/禁止换算百分比/);
 assert.match(step.messages[0].content,/不能断言研究没测/);
 assert.match(step.messages[0].content,/相对时点/);
 assert.match(step.messages[0].content,/不.*捏造|不得自行.*数值/);
});
