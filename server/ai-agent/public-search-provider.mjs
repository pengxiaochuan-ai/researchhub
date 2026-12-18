import {request as httpsRequest} from 'node:https';
import {safePublicQuery,parseWebCandidates} from './smart-search-contract.mjs';

const invalid=()=>{throw Error('SMART_SEARCH_UNAVAILABLE');};
export function parseExaResponse(raw){
 // The hosted service returns either JSON-RPC or a single SSE result.
 const frames=raw.trimStart().startsWith('{')?[raw]:raw.split(/\r?\n/).filter(s=>s.startsWith('data:')).map(s=>s.slice(5));
 let v;
 try{if(frames.length!==1)invalid();v=JSON.parse(frames[0]);}catch{invalid();}
 if(v?.id!==1||v.jsonrpc!=='2.0'||v.error||v.result?.isError||!Array.isArray(v.result?.content))invalid();
 const values=v.result.content.filter(c=>c?.type==='text'&&typeof c.text==='string').map(c=>c.text);
 const results=parseWebCandidates(values.join('\n'));
 if(!results.length)invalid();
 return results;
}

// The server owns the endpoint, request shape and limits. No model keys,
// user credentials, context, redirect following or arbitrary destinations.
export async function searchPublicWeb({query,numResults},{signal}={}){
 safePublicQuery(query);
 if(!Number.isInteger(numResults)||numResults<1||numResults>5)invalid();
 const body=JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'web_search_exa',arguments:{query,numResults}}});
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
 // Project only validated candidates, preserving their actual URLs and text.
 return parseExaResponse(response).slice(0,numResults);
}
