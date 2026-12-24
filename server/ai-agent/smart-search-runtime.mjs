import {openResearchTopic} from './research-question.mjs';
import {issuerOverview,versionQuestion,withIssuerOverviews,guideSearchHint,guideReadHint} from './guideline-source.mjs';
import {searchPublicWeb,readIssuerPage} from './public-search-provider.mjs';
import {researchTool,researchRequest,researchRecord,prefersPaperSynthesis,paperKeywords} from './public-research-search.mjs';
import {createServer} from 'node:http';
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdtemp,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {prepareHubWorkspace,startHubPreflightRuntime} from './opencode-runtime.mjs';
import {SMART_INSTRUCTION,SMART_TOOLS,safePublicQuery,parseWebCandidates} from './smart-search-contract.mjs';
import {acceptGroundedAnswer,PAPER_SELECTION_INSTRUCTION,pickPaperSentences,paperOutputFields,PAPER_SYNTHESIS_INSTRUCTION,expandPaperSynthesis,paperSentences,paperPreview,paperNarrative,paperStatisticMarkers,preparePaperWriter} from './smart-search-grounding.mjs';
import {fetchPublicPage,publicWebUrl} from './public-web-fetch.mjs';
import {routeDigest} from './skill-routing.mjs';
import {hubOpenCodeBinary}from'./opencode-installation.mjs';
const fail=code=>{throw Object.assign(Error(code),{code});};
export const modelTokenBound=(messages,tools)=>Buffer.byteLength(JSON.stringify({messages,tools}))+2048;
// Reserve one remaining provider call for final synthesis. Recovery is a
// single extra read batch, never a new search or a replay of the failed URLs.
export function guideRecoverySources(state,calls){
 if(!state.guide||state.indexTool||state.recoveryUrls||calls>=4||state.reads>=4||
    !state.readFailures.size||state.readResults.size)return [];
 const discovered=new Set(state.tools.filter(t=>t.status==='completed'&&['websearch','hub_public_websearch'].includes(t.tool)).flatMap(t=>t.urls));
 const failed=new Set([...state.readFailures.values()].map(f=>f.url));
 return state.sources.filter(({url})=>{
  if(!discovered.has(url)||failed.has(url)||!issuerOverview(url))return false;
  const path=new URL(url).pathname;
  return /^\/guidance\/[^/]+(?:\/chapter\/[^/.]+)?\/?$/i.test(path);
 });
}
export function smartModelStep(query,messages,state,networkEnabled){
 const fixed=state.readResults.size>0||!networkEnabled;
 const tool=networkEnabled&&!fixed?researchTool(query):null;
 const guide=networkEnabled&&!tool&&versionQuestion(query)&&!state.indexTool;
 if(tool&&state.synthesis)return{tools:[tool],messages:messages.map(m=>m.role==='system'?{...m,content:m.content+'\n按问题提炼公开检索词。分别调用两次论文工具。每次只填 keywords，一个空格分隔的短英文词串。两组都要保留核心人群和干预，第一组查直接比较，第二组用同义词查综述。每组只用三至七个词，不能相同。禁用标点、布尔式、作者和 patient。'}:m)};
 if(tool&&state.comparePapers)return {tools:[tool],messages:messages.map(m=>m.role==='system'?{...m,content:m.content+'\n比较研究方法时，同时提出至多两组不同的简短英文关键词，各检索一次。优先原始研究。不要发起额外检索。'}:m)};
 const inquiry=networkEnabled&&!tool&&!guide&&openResearchTopic(query);
 const inquiryHint='明确区分直接比较与跨研究推测、早期预测与同期识别。优先查找原始研究并读取原文，保留研究对象、干预与比较条件。分开说明现状、证据不足、限于本次所读的研究空白，以及可证伪的候选方向。明确比较对象、直接结局和替代指标的差异，提出哪种结果会否定假设。不得声称已查新。';
 const synthesis=state.synthesis&&state.readResults.size>0;
 if(synthesis){
  const sources=state.sources.filter(s=>s.coverage==='webpage-excerpt'&&s.kind==='public-research-record'&&s.text?.trim())
   .map(s=>({id:s.id,title:paperPreview(s.title??''),coverage:s.coverage,choices:paperSentences(s).map(({key,text})=>({key,text:paperPreview(text)}))}));
  if(sources.some(s=>!s.choices.length))fail('SMART_NO_PAGE_EVIDENCE');
  return {tools:[],messages:[{role:'system',content:PAPER_SYNTHESIS_INSTRUCTION},
   {role:'user',content:JSON.stringify({question:query,scope:'仅依据本批摘要原句，未读全文，未覆盖的内容保持未知。',sources,unavailableSources:[...(state.readFailures?.values()??[])]})}]};
 }
 const official=guide&&state.sources.some(s=>s.coverage==='publisher-link');
 const tools=fixed?[]:tool?[tool]:official||state.sources.some(s=>s.coverage==='user-url')&&/读取|访问|阅读|打开/.test(query)?SMART_TOOLS.filter(t=>t.function.name==='hub_public_webfetch'):SMART_TOOLS;
 if(!fixed&&guide&&state.recoveryUrls){
  const sources=state.sources.filter(s=>state.recoveryUrls.has(s.url)).map(s=>({...s,text:''}));
  return {tools:SMART_TOOLS.filter(t=>t.function.name==='hub_public_webfetch'),messages:[{role:'system',content:SMART_INSTRUCTION+'\n首批网页均未读到。仅从下列已发现的发布方链接选择与问题相符的页面补读一次，最多两页。不匹配时不要读取。'},
   {role:'user',content:JSON.stringify({question:query,sources})}]};
 }
 // Once discovery has run, select pages from the verified candidates only.
 // Keep the full receipts on state, not in each successive model context.
 if(!fixed&&(guide||inquiry)&&state.searches&&state.sources.length){
  const sources=state.sources.filter(s=>s.coverage==='search-snippet'||s.coverage==='publisher-link'||s.coverage==='user-url');
  if(sources.length)return {tools:SMART_TOOLS.filter(t=>t.function.name==='hub_public_webfetch'),messages:[
   {role:'system',content:SMART_INSTRUCTION+'\n'+(guide?guideSearchHint:inquiryHint)+'\n从下列候选中选择与问题最相关的原始来源，用阅读工具一次打开一至两页。候选摘要仅供选页。'},
   {role:'user',content:JSON.stringify({question:query,sources})}]};
 }
 if(!fixed&&(guide||inquiry))return{tools,messages:messages.map(m=>m.role==='system'?{...m,content:m.content+'\n'+(guide?guideSearchHint:inquiryHint)}:m)};
 return{tools,messages:fixed?[{role:'system',content:SMART_INSTRUCTION+(guide?'\n'+guideReadHint:inquiry?'\n'+inquiryHint:'')},{role:'user',content:JSON.stringify({question:query,scope:'本批实际网页证据已固定，不再调用工具；仅搜索摘要不作全文依据，多源比较若仅部分已读须明确未完成范围。',sources:state.sources.filter(s=>s.text?.trim()&&(!(guide||inquiry)||!state.readResults.size||s.coverage==='webpage-excerpt')),unavailableSources:[...(state.readFailures?.values()??[])]})}]:messages};
}
export function assertWebTrace(tools,trace){
 for(const tool of tools){
  const actual=trace.find(t=>t.callId===tool.callId&&t.tool===tool.tool&&t.status==='completed');
  if(tool.tool==='hub_public_websearch'){
   if(!actual||actual.input?.query!==tool.query||actual.input?.numResults!==tool.numResults||actual.outputHash!==tool.outputHash)fail('SMART_TOOL_TRACE_MISSING');
   continue;
  }
  if(!actual||(tool.tool==='websearch'?(actual.metadata?.provider!=='exa'||actual.input?.query!==tool.query||actual.outputHash!==tool.outputHash):actual.input?.url!==tool.requestedUrl))fail('SMART_TOOL_TRACE_MISSING');
 }
}
export function fitModelTranscript(messages,tools,knownTokens,budget){
 if(!Number.isSafeInteger(budget))fail('SMART_RESERVATION_LIMIT');
 for(const limit of [3000,2000,1000,512,320,192]){
  const sourceView=s=>{
   if(messages[0]?.content===PAPER_SYNTHESIS_INSTRUCTION&&Array.isArray(s.choices)){
    let size=0;
    const choices=s.choices.filter(c=>{
     if(size&&size+c.text.length>limit)return false;
     size+=c.text.length;
     return true;
    });
    return {...s,choices,truncated:choices.length<s.choices.length};
   }
   return limit<=512&&tools.length&&['search-snippet','publisher-link','user-url'].includes(s.coverage)?
    {id:s.id,url:s.url,coverage:s.coverage,title:s.title?.slice(0,limit===512?80:40),text:limit===512?s.text.slice(0,60):'',truncated:true}:
    ({id:s.id,url:s.url,title:limit<512?s.title?.slice(0,48):s.title,text:s.text.slice(0,s.coverage==='search-snippet'?Math.min(limit,200):limit),coverage:s.coverage,truncated:!!s.truncated||s.text.length>(s.coverage==='search-snippet'?Math.min(limit,200):limit),retrievedAt:s.retrievedAt});
  };
  const result=messages.map(m=>{
   if(!['user','tool'].includes(m.role))return m;
   let value;try{value=JSON.parse(m.content);}catch{return m;}
   if(value.source)value={...value,source:sourceView(value.source)};
   if(value.sources)value={...value,sources:value.sources.map(sourceView)};
   return{...m,content:JSON.stringify(value)};
  });
  if(knownTokens+modelTokenBound(result,tools)<=budget)return result;
 }
 fail('SMART_RESERVATION_LIMIT');
}
export function approveWebToolCalls(calls,state,networkEnabled){
 if(!networkEnabled||!Array.isArray(calls)||!calls.length||calls.length>2)fail('SMART_TOOL_DENIED');
 const approved=[],planned=new Set();
 if(state.indexTool&&(state.sources.length||calls.length>1&&!(state.indexTool==='hub_public_papers'&&state.comparePapers)))fail('SMART_TOOL_DENIED');
 for(const call of calls){
  if(typeof call.id!=='string'||!/^[\w-]{1,160}$/.test(call.id)||state.callIds.has(call.id))fail('SMART_TOOL_DENIED');
  let args;try{args=JSON.parse(call.arguments);}catch{fail('SMART_TOOL_INPUT');}
  if(!args||Array.isArray(args)||typeof args!=='object')fail('SMART_TOOL_INPUT');
  if(state.indexTool){
   if(call.name!==state.indexTool)fail('SMART_TOOL_DENIED');
   const url=researchRequest(call.name,args,{synthesis:state.synthesis,slot:state.searches,primaryKeywords:planned.values().next().value});
   if(state.synthesis){
    const terms=paperKeywords(args.keywords).trim().toLowerCase().replace(/\s+/g,' ');
    if(planned.has(terms)||state.searches>=2)fail('SMART_TOOL_DENIED');
    planned.add(terms);
   }
   if(state.sources.some(s=>s.url.toLowerCase()===url.toLowerCase()))fail('SMART_TOOL_DENIED');
   state.sources.push({id:'W'+(state.sources.length+1),url,title:url,text:'',coverage:'search-request'});
   state.callIds.add(call.id);state.searches++;
   approved.push({id:call.id,type:'function',function:{name:'hub_public_webfetch',arguments:JSON.stringify({url})}});
   continue;
  }
  if(state.recoveryUrls&&(call.name!=='hub_public_webfetch'||!state.recoveryUrls.has(args.url)||
     approved.some(c=>JSON.parse(c.function.arguments).url===args.url)))fail('SMART_TOOL_DENIED');
  if(call.name==='websearch'){
   if(Object.keys(args).some(k=>!['query','numResults'].includes(k))||state.searches>=2||!Number.isInteger(args.numResults??3)||(args.numResults??3)<1||(args.numResults??3)>5)fail('SMART_TOOL_LIMIT');
   args={query:safePublicQuery(args.query),numResults:args.numResults??3};state.searches++;
  }else if(call.name==='hub_public_webfetch'){
   if(Object.keys(args).join(',')!=='url'||state.reads>=4)fail('SMART_TOOL_LIMIT');
   args={url:publicWebUrl(args.url).href};
   if(!state.sources.some(s=>s.url===args.url))fail('SMART_SOURCE_NOT_DISCOVERED');state.reads++;
  }else fail('SMART_TOOL_DENIED');
  state.callIds.add(call.id);approved.push({id:call.id,type:'function',function:{name:call.name,arguments:JSON.stringify(args)}});
 }
 return approved;
}
export function canonicalToolResults(messages,state){
 return state.pending.map(call=>{
  const found=messages.filter(m=>m.role==='tool'&&m.tool_call_id===call.id);if(found.length!==1||typeof found[0].content!=='string')fail('SMART_TOOL_RESULT_MISSING');
  let content;
  if(call.name==='websearch'){
   const receipt=state.searchReceipts?.get(call.id);
   if(receipt&&routeDigest(found[0].content)!==receipt.outputHash)fail('SMART_TOOL_TRACE_MISSING');
   const original=receipt?.candidates??parseWebCandidates(found[0].content);if(!original.length)fail('SMART_SEARCH_UNAVAILABLE');
   const candidates=state.guide?withIssuerOverviews(original):original;
   for(const source of candidates)if(!state.sources.some(s=>s.url===source.url))state.sources.push({...source,id:'W'+(state.sources.length+1)});
   content={sources:candidates.map(s=>state.sources.find(t=>t.url===s.url))};
   state.tools.push({tool:call.name,...receipt&&{tool:'hub_public_websearch',numResults:JSON.parse(call.arguments).numResults,provider:'exa'},callId:call.id,query:JSON.parse(call.arguments).query,status:'completed',at:new Date().toISOString(),outputHash:routeDigest(found[0].content),urls:original.map(s=>s.url)});
  }else{
   const failure=state.readFailures?.get(call.id),source=state.readResults.get(call.id);
   if(failure){if(!found[0].content.includes(failure.hash))fail('SMART_READ_NOT_EXECUTED');content={unavailableSource:failure,notRead:true};}
   else{if(!source||!found[0].content.includes(source.textHash))fail('SMART_READ_NOT_EXECUTED');content={source};}
  }
  return{role:'tool',tool_call_id:call.id,content:JSON.stringify(content)};
 });
}
function reply(res,input,message,usage){
 const common={id:'hub-'+randomUUID(),model:'deepseek-v4-pro',created:Math.floor(Date.now()/1000)},finish=message.tool_calls?.length?'tool_calls':'stop';
 if(!input.stream){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({...common,object:'chat.completion',choices:[{index:0,message,finish_reason:finish}],usage}));return;}
 res.writeHead(200,{'Content-Type':'text/event-stream'});
 const delta={role:'assistant',...(message.content?{content:message.content}:{}),...(message.tool_calls?{tool_calls:message.tool_calls.map((c,index)=>({...c,index}))}:{})};
 res.write('data: '+JSON.stringify({...common,object:'chat.completion.chunk',choices:[{index:0,delta,finish_reason:null}]})+'\n\n');
 res.write('data: '+JSON.stringify({...common,object:'chat.completion.chunk',choices:[{index:0,delta:{},finish_reason:finish}],usage})+'\n\n');res.end('data: [DONE]\n\n');
}
// All model calls and tools run inside a fresh Hub-owned OpenCode session.
// Harness metadata is never forwarded; the canonical transcript is server-owned.
export async function runSmartSearch({root,tenantId,query,sources=[],networkEnabled,authorize,authorizeNetwork,providerCall,recordUsage,tokenBudget,signal,filterText,readPage=fetchPublicPage,search=searchPublicWeb,startRuntime=startHubPreflightRuntime}){
 const check=async external=>{signal?.throwIfAborted();if(await authorize()!==true)fail('SMART_ACCESS_DENIED');if(external&&(!networkEnabled||await authorizeNetwork()!==true))fail('HUB_NETWORK_DISABLED');};
 await check(false);
 const token=randomBytes(32).toString('hex'),state={guide:networkEnabled&&versionQuestion(query),indexTool:networkEnabled?researchTool(query)?.function.name:null,sources:structuredClone(sources),tools:[],searches:0,reads:0,searchReceipts:new Map(),callIds:new Set(),pending:[],readResults:new Map(),readFailures:new Map()};
 state.synthesis=state.indexTool==='hub_public_papers'&&prefersPaperSynthesis(query);
 state.comparePapers=state.synthesis||state.indexTool==='hub_public_papers'&&openResearchTopic(query)&&
  /比较|相比|两种|两类|两者|分别研究|联合验证/.test(query)&&!/单篇|单个|(?:只|仅|限)(?:查找|检索|找|查|看|要|读取|读)?(?:一|1)(?:篇|次|项)|(?:一|1)篇/.test(query);
 if(networkEnabled)for(const match of query.matchAll(/https:\/\/[^\s，。；）)]+/g)){const url=publicWebUrl(match[0]).href;if(!state.sources.some(s=>s.url===url))state.sources.push({id:'W'+(state.sources.length+1),url,title:url,text:'',coverage:'user-url',retrievedAt:new Date().toISOString()});}
 const messages=[{role:'system',content:SMART_INSTRUCTION},{role:'user',content:JSON.stringify({question:query,scope:networkEnabled?'公开网页检索':'仅本次固定网页证据，不联网',sources:state.sources})}];
 const modelInputs=[];let runtime,workspaceRoot,paths,proxyError,active=false,calls=0,knownTokens=0,final,finalRaw,providerPending;
 const proxy=createServer(async(req,res)=>{
  try{
   if(req.method!=='POST'||req.headers.authorization!==`Bearer ${token}`||!['/v1/chat/completions','/tools/read'].includes(req.url)||proxyError)fail('SMART_PROXY_DENIED');
   let body='';for await(const chunk of req){body+=chunk;if(body.length>256000)fail('SMART_PROXY_LIMIT');}const input=JSON.parse(body);
   if(req.url==='/tools/read'){
    await check(true);
    if(Object.hasOwn(input,'query')){
     const pending=state.pending.find(c=>c.name==='websearch'&&routeDigest(JSON.parse(c.arguments))===routeDigest(input)&&!state.searchReceipts.has(c.id));
     if(!pending)fail('SMART_SEARCH_NOT_REQUESTED');
     state.searchReceipts.set(pending.id,null);
     const candidates=await search(input,{signal});
     await check(true);
     if(!candidates.length)fail('SMART_SEARCH_UNAVAILABLE');
     const output=JSON.stringify({candidateHash:routeDigest(candidates)});
     state.searchReceipts.set(pending.id,{candidates,outputHash:routeDigest(output)});
     res.writeHead(200,{'Content-Type':'application/json'});res.end(output);return;
    }
    const pending=state.pending.find(c=>c.name==='hub_public_webfetch'&&JSON.parse(c.arguments).url===input.url&&!state.readResults.has(c.id));if(!pending||Object.keys(input).join(',')!=='url')fail('SMART_READ_NOT_REQUESTED');
    let page;
    try{
     // A public issuer overview can be read by the existing search provider.
     // No redirects or parameters from the question are forwarded to it.
     if(state.guide&&readPage===fetchPublicPage&&issuerOverview(input.url)===input.url){
      await check(true);
      try{page=await readIssuerPage(input.url,{signal});}
      catch{await check(true);}
     }
     page??=await readPage(input.url,{authorize:async()=>{await check(true);return true;},signal,maxCharacters:4500,versionReview:state.guide,...state.synthesis&&{timeoutMs:25000},...state.indexTool&&{readRecord:body=>researchRecord(state.indexTool,body,input.url)}});
     if(state.recoveryUrls&&issuerOverview(page.url)!==issuerOverview(input.url))fail('WEB_PAGE_UNAVAILABLE');
    }
    catch(error){
     await check(true);const code=error.code??error.message;
     if(!(state.comparePapers&&code==='SMART_NO_RECORD')&&!/^WEB_(?:HTTP_\d+|PAGE_UNAVAILABLE|CONTENT_TYPE_REJECTED|CONTENT_ENCODING_REJECTED|ENCODING_UNSUPPORTED|RESPONSE_TOO_LARGE)$|^(?:ENOTFOUND|EAI_AGAIN|ECONNRESET|ETIMEDOUT|ECONNREFUSED)$/.test(code)&&error.name!=='TimeoutError')throw error;
     const body={sourceId:state.sources.find(s=>s.url===input.url)?.id,url:input.url,code:error.name==='TimeoutError'?'WEB_TIMEOUT':code,at:new Date().toISOString()},failure={...body,hash:routeDigest(body)};
     state.readFailures.set(pending.id,failure);state.tools.push({tool:'hub_public_webfetch',callId:pending.id,status:'failed',at:body.at,requestedUrl:input.url,error:failure.code,failureHash:failure.hash});
     res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({failure}));return;
    }
    await check(true);
    const original=state.sources.find(s=>s.url===input.url);if(!original)fail('SMART_SOURCE_NOT_DISCOVERED');
    const source={...page,id:original.id,discoveredUrl:original.url};Object.assign(original,source);state.readResults.set(pending.id,source);
    state.tools.push({tool:'hub_public_webfetch',callId:pending.id,status:'completed',at:new Date().toISOString(),url:source.url,requestedUrl:input.url,textHash:source.textHash,...source.via&&{provider:source.via},...state.indexTool&&{search:state.indexTool}});
    res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({source}));return;
   }
   if(active||final||calls>=5||!Array.isArray(input.messages))fail('SMART_NO_AUTOMATIC_RETRY');active=true;
   await check(false);
   if(state.pending.length){messages.push(...canonicalToolResults(input.messages,state));state.pending=[];}
   if(state.comparePapers&&state.readResults.size>1){
    // A repeated PMID is one source. Keep both tool events in the execution trace.
    state.sources=state.sources.filter((s,i,all)=>all.findIndex(other=>other.url===s.url)===i);
   }
   if(state.readFailures.size&&!state.readResults.size){
    const options=guideRecoverySources(state,calls);
    if(!options.length)fail('SMART_NO_PAGE_EVIDENCE');
    await check(true);
    state.recoveryUrls=new Set(options.map(s=>s.url));
   }
   if(state.synthesis&&state.readResults.size&&!state.sources.length)fail('SMART_NO_PAGE_EVIDENCE');
   const step=smartModelStep(query,messages,state,networkEnabled);
   const invoke=async(bound,tools)=>{
    if(calls>=5)fail('SMART_NO_AUTOMATIC_RETRY');
    await check(false);
    calls++;modelInputs.push({step:calls,hash:routeDigest(bound)});
    providerPending=providerCall(structuredClone(bound),tools);
    const result=await providerPending;
    if(!result||result.usedMock||!result.usage||typeof result.content!=='string'&&result.content!==null&&result.content!==undefined)fail('SMART_PROVIDER_UNKNOWN');
    recordUsage(result);knownTokens+=result.usage.totalTokens;
    await check(false);
    return result;
   };
   let bound=fitModelTranscript(step.messages,step.tools,knownTokens,tokenBudget),writer,selectedOriginal;
   if(step.messages[0]?.content===PAPER_SYNTHESIS_INSTRUCTION){
    const visible=JSON.parse(bound.at(-1).content);
    // Selection and writing are different calls on the same reserved turn.
    // The writer sees neither discarded sentences nor the selection response.
    let selected=visible.sources.map(({id,choices})=>({id,choices}));
    if(selected.some(s=>s.choices.length>1)){
     const picking=[{role:'system',content:PAPER_SELECTION_INSTRUCTION},bound.at(-1)];
     if(knownTokens+modelTokenBound(picking,[])>tokenBudget)fail('SMART_RESERVATION_LIMIT');
     const picks=await invoke(picking,[]);
     if(picks.toolCalls?.length)fail('SMART_TOOL_DENIED');
     selected=pickPaperSentences(picks.content,selected);
    }
    selected=selected.map(s=>{
     const source=state.sources.find(row=>row.id===s.id);
     const chosen=paperSentences(source).find(row=>row.key===s.choices[0].key);
     if(!chosen)fail('SMART_OUTPUT_INVALID');
     return {...s,statisticMarkers:paperStatisticMarkers(chosen.text)};
    });
    selectedOriginal=selected;
    writer=preparePaperWriter(selected);
    bound=fitModelTranscript([bound[0],{role:'user',content:JSON.stringify({question:query,sources:writer.sources,output:paperOutputFields(selected)})}],[],knownTokens,tokenBudget);
   }
   const result=await invoke(bound,step.tools);
   const approved=result.toolCalls?.length?approveWebToolCalls(result.toolCalls,state,networkEnabled&&step.tools.length>0):[];
   if(approved.length){await check(true);state.pending=approved.map(c=>({id:c.id,name:c.function.name,arguments:c.function.arguments}));}
   else{if(state.guide&&!state.readResults.size)fail('SMART_NO_PAGE_EVIDENCE');
    if(!state.sources.some(s=>s.text?.trim()))fail('SMART_NO_EVIDENCE');
    finalRaw=result.content;
    const shown=state.synthesis&&state.readResults.size?JSON.parse(bound.at(-1).content).sources:null;
    if(writer&&!writer.sources.every((s,i)=>s.id===shown?.[i]?.id&&s.choices.length===1&&
     s.choices[0].key===shown[i].choices[0]?.key&&s.choices[0].text===shown[i].choices[0]?.text))fail('SMART_OUTPUT_INVALID');
    const proposed=shown?expandPaperSynthesis(writer?writer.restore(finalRaw):finalRaw,state.sources,selectedOriginal??shown):finalRaw;
    const guard=(text,quotes)=>{
     const filtered=filterText?filterText(text,shown&&quotes?quotes:state.sources):text;
     return shown&&quotes?paperNarrative(text,filtered,quotes):filtered;
    };
    final=acceptGroundedAnswer(proposed,state.sources,guard);
    if(state.readFailures.size){final.text+='\n\n部分网页未能读取，本次未完成这些来源的正文核对：\n'+[...state.readFailures.values()].map(f=>`- [未读取的网页](${f.url}) · ${f.code==='WEB_TIMEOUT'?'读取超时':f.code==='SMART_NO_RECORD'?'本次未获得可核对的题录':'网站限制或内容暂不可读取'}；不得据此作完整比较。`).join('\n');final.validation={...final.validation,status:'partial',textHash:routeDigest(final.text)};}
   }
   const message={role:'assistant',content:result.content??null,...(approved.length?{tool_calls:approved}:{})};messages.push(message);
   // Provider uses its canonical tool name. OpenCode runs the isolated MCP
   // tool; its actual call ID, inputs and response digest are checked below.
   const harness=approved.length?{...message,tool_calls:approved.map(call=>call.function.name==='websearch'?{...call,function:{...call.function,name:'hub_public_websearch'}}:call)}:message;
   reply(res,input,harness,{prompt_tokens:result.usage.promptTokens,completion_tokens:result.usage.completionTokens,total_tokens:result.usage.totalTokens});active=false;
  }catch(error){proxyError??=error;res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{message:'SMART_EXECUTION_UNAVAILABLE',type:'invalid_request_error'}}));}
 });
 await new Promise((resolve,reject)=>{proxy.once('error',reject);proxy.listen(0,'127.0.0.1',resolve);});
 try{
  workspaceRoot=await realpath(await mkdtemp(join(tmpdir(),'researchhub-smart-search-')));
  paths=await prepareHubWorkspace({root:workspaceRoot,tenantId,deploymentId:'hub-smart-search',mode:'smart-search',instruction:SMART_INSTRUCTION,mcp:networkEnabled?{hub_public:{type:'local',command:[process.execPath,fileURLToPath(new URL('./public-web-mcp-bridge.mjs',import.meta.url))],enabled:true,timeout:20000}}:{},provider:{baseURL:`http://127.0.0.1:${proxy.address().port}/v1`,apiKey:token,model:'deepseek-v4-pro'}});
  await writeFile(paths.workspace+'/public-bridge.json',JSON.stringify({url:`http://127.0.0.1:${proxy.address().port}/tools/read`,token}),{mode:0o600,flag:'wx'});
  runtime=await startRuntime({bin:await hubOpenCodeBinary(),paths});
  if(networkEnabled&&startRuntime===startHubPreflightRuntime){
   const deadline=Date.now()+20000;
   for(;;){
    signal?.throwIfAborted();
    const row=await runtime.client.json(runtime.client.locationPath('/api/mcp'));
    if(row.data?.some(x=>x.name==='hub_public'&&x.status?.status==='connected'))break;
    if(Date.now()>=deadline)fail('SMART_READER_UNAVAILABLE');
    await new Promise(resolve=>setTimeout(resolve,180));
   }
  }
  const session=await runtime.client.createSession('Hub public smart search');
  const response=await runtime.client.sendMessage(session.id,{agent:'qiyan',providerID:'deepseek',modelID:'deepseek-v4-pro',text:query,timeoutMs:120000,signal,tools:networkEnabled?{hub_public_websearch:true,hub_public_webfetch:true}:{}});
  if(proxyError)throw proxyError;
  if(response.info?.error||!final||state.pending.length)fail('SMART_EXECUTION_FAILED');
  if(response.parts.filter(p=>p.type==='text').map(p=>p.text).join('').trim()!==finalRaw.trim())fail('SMART_RESULT_CHANGED');
  const actual=await runtime.client.listMessages(session.id),trace=actual.flatMap(m=>m.parts??[]).filter(p=>p.type==='tool').map(p=>({tool:p.tool,callId:p.callID,status:p.state?.status,input:p.state?.input,outputHash:routeDigest(p.state?.output??''),metadata:p.state?.metadata}));
  assertWebTrace(state.tools,trace);
  if(networkEnabled&&!state.tools.length)fail('SMART_TOOL_NOT_EXECUTED');
  await check(false);
  return{...final,sources:state.sources,tools:state.tools,runtimeEvidence:{runtime:'hub-opencode',version:runtime.version,sessionId:session.id,providerCalls:calls,modelInputs,trace,traceHash:routeDigest(trace),responseHash:routeDigest(response),completedAt:new Date().toISOString()}};
 }catch(error){
  if(providerPending)await providerPending.catch(()=>{});
  throw proxyError??error;
 }finally{
  try{await runtime?.stop();}
  finally{
   proxy.closeAllConnections();await new Promise(resolve=>proxy.close(resolve));
   if(workspaceRoot)await rm(workspaceRoot,{recursive:true,force:true});
  }
 }
}
