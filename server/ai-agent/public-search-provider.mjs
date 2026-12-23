import {request as httpsRequest} from 'node:https';
import {createHash} from 'node:crypto';
import {issuerOverview} from './guideline-source.mjs';
import {safePublicQuery,parseWebCandidates} from './smart-search-contract.mjs';

const invalid=()=>{throw Error('SMART_SEARCH_UNAVAILABLE');};
function textResults(raw){
 // The hosted service returns either JSON-RPC or a single SSE result.
 const frames=raw.trimStart().startsWith('{')?[raw]:raw.split(/\r?\n/).filter(s=>s.startsWith('data:')).map(s=>s.slice(5));
 let v;
 try{if(frames.length!==1)invalid();v=JSON.parse(frames[0]);}catch{invalid();}
 if(v?.id!==1||v.jsonrpc!=='2.0'||v.error||v.result?.isError||!Array.isArray(v.result?.content))invalid();
 const values=v.result.content.filter(c=>c?.type==='text'&&typeof c.text==='string').map(c=>c.text);
 return values;
}
export function parseExaResponse(raw){
 const results=parseWebCandidates(textResults(raw).join('\n'));
 if(!results.length)invalid();
 return results;
}

// The server owns the endpoint, request shape and limits. No model keys,
// user credentials, context, redirect following or arbitrary destinations.
export async function searchPublicWeb({query,numResults},{signal}={}){
 safePublicQuery(query);
 if(!Number.isInteger(numResults)||numResults<1||numResults>5)invalid();
 const response=await providerRequest({name:'web_search_exa',arguments:{query,numResults}},signal);
 return parseExaResponse(response).slice(0,numResults);
}
async function providerRequest(params,signal){
 const body=JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params});
 const timeout=AbortSignal.timeout(12500);
 const response=await new Promise((resolve,reject)=>{
  const req=httpsRequest('https://mcp.exa.ai/mcp',{method:'POST',agent:false,signal:signal?AbortSignal.any([signal,timeout]):timeout,
   headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream','Content-Length':Buffer.byteLength(body)}},res=>{
    if(res.statusCode!==200){res.destroy();reject(Error('SMART_SEARCH_UNAVAILABLE'));return;}
    const chunks=[];let n=0;
    res.on('data',b=>{n+=b.length;if(n>524288){res.destroy();reject(Error('SMART_SEARCH_UNAVAILABLE'));}else chunks.push(b);});
    res.on('error',reject);
    res.on('end',()=>resolve(Buffer.concat(chunks).toString('utf8')));
   });
  req.on('error',reject);req.end(body);
 }).catch(invalid);
 return response;
}

// This is a distinct, single-URL page read. Never promote search highlights.
// Send only the public canonical publisher path, never query strings or a
// user-supplied destination. Only the verified publication may supply text.
const pageHash=s=>createHash('sha256').update(s).digest('hex');
export function parseIssuerPage(raw,url){
 if(issuerOverview(url)!==url)invalid();
 const items=textResults(raw);
 if(!items.length||items.length>3)invalid();
 const text=items.join('\n').normalize('NFC').replace(/\r/g,'').trim();
 const id=url.split('/').at(-1).toUpperCase();
 const declared=[...text.matchAll(/^\s*URL:\s*(https?:\/\/\S+)/gmi)];
 if(declared.some(m=>issuerOverview(m[1])!==url)||
  /^(?:Highlights:|Error:)|CRAWL_HTTP_|checking your browser|verify you are human|enable javascript and cookies|captcha|access denied/imu.test(text)||
  !/NICE\s+(?:guideline|guidance|clinical guideline)/iu.test(text)||
  !new RegExp('\\b'+id+'\\b','i').test(text)||
  !/\bPublished(?:\s+(?:on|date))?\s*[:* ]*\s*\d{1,2}\s+[a-z]{3,9}\s+\d{4}\b/iu.test(text)||
  !/\b(?:This guideline|Recommendations|This guidance)\b/i.test(text))invalid();
 const title=text.match(/^(?:Title:|# )\s*([^\n]{4,220})/im)?.[1]??'NICE '+id;
 const excerpt=text.slice(0,4500);
 return {kind:'public-web',via:'web_fetch_exa',url,requestedUrl:url,redirects:[],title,text:excerpt,
  coverage:'webpage-excerpt',truncated:true,retrievedAt:new Date().toISOString(),
  rawHash:pageHash(raw),textHash:pageHash(excerpt)};
}
export async function readIssuerPage(url,{signal}={}){
 if(!url||issuerOverview(url)!==url)invalid();
 const raw=await providerRequest({name:'web_fetch_exa',arguments:{urls:[url],maxCharacters:7000}},signal);
 return parseIssuerPage(raw,url);
}
