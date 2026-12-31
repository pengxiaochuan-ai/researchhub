import {lookup} from 'node:dns/promises';
import {request} from 'node:https';
import {gunzipSync} from 'node:zlib';
import {isIP} from 'node:net';
import {createHash} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import {isPublicAddress,publicWebUrl} from './public-web-fetch.mjs';

// fetchPublicPage requests HTML and accepts only JSON record readers. Europe PMC
// rejects HTML negotiation, and PubMed returns XML. Preserve the same IP policy
// with stricter destinations and no redirects or ambient headers.
const endpoints = new Set([
  'https://www.ebi.ac.uk/europepmc/webservices/rest/search',
  'https://clinicaltrials.gov/api/v2/studies',
  'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi',
  'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi',
]);
const articleXml=url=>url.origin==='https://www.ebi.ac.uk' &&
  /^\/europepmc\/webservices\/rest\/PMC[1-9]\d{0,10}\/fullTextXML$/.test(url.pathname)&&!url.search;
const permitted=url=>endpoints.has(url.origin+url.pathname)||articleXml(url);
const maxBytes=2097152;
export const digest=value=>createHash('sha256').update(value).digest('hex');
export const invalid=(code='RESEARCH_INDEX_RESPONSE')=>{throw Object.assign(Error(code),{code});};

// Resolve only the address family we will use. Never fall back after an
// invalid answer or after attempting a connection.
export async function resolveIndexAddress(host,resolve=lookup){
  for(const family of [4,6]){
    let rows;
    try{rows=await resolve(host,{all:true,family,verbatim:true});}
    catch(e){if(family===4&&['ENOTFOUND','ENODATA'].includes(e.code))continue;throw e;}
    if(!rows.length)continue;
    if(rows.length>32||rows.some(r=>r.family!==family||isIP(r.address)!==family||!isPublicAddress(r.address)))
      invalid('RESEARCH_INDEX_DESTINATION');
    return rows[0];
  }
  invalid('RESEARCH_INDEX_DESTINATION');
}

async function pinnedFetch(href,{headers,signal,check}){
  const url=publicWebUrl(href);
  if(!permitted(url))invalid('RESEARCH_INDEX_DESTINATION');
  const pinned=await resolveIndexAddress(url.hostname);
  signal.throwIfAborted();
  await check();
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const req=request(url,{headers,signal,agent:false,family:pinned.family,
      lookup:(_host,opts,done)=>opts?.all?done(null,[pinned]):done(null,pinned.address,pinned.family)},
    response=>{
      const type=String(response.headers['content-type']??'');
      const encoding=String(response.headers['content-encoding']??'identity');
      const status=response.statusCode;
      if(status!==200||!['identity','gzip'].includes(encoding)){
        response.destroy();resolve({status,headers:new Headers()});return;
      }
      resolve({status,headers:new Headers({'content-type':type}),body:response,encoding});
    });
    req.on('error',reject);req.end();
  });
}

// The anonymous NCBI request limit is shared by searches and fetches.
// Space request starts across all concurrent reviews in this process.
let nextNcbi=0;
async function ncbiSlot(signal){
  while(Date.now()<nextNcbi)await wait(nextNcbi-Date.now(),undefined,{signal});
  nextNcbi=Date.now()+360;
}

export async function readIndex(url,{receipt,check,signal,fetchImpl,alternateXml=false}){
  const href=publicWebUrl(url.href).href;
  if(!permitted(url))invalid('RESEARCH_INDEX_DESTINATION');
  const xml=url.pathname.endsWith('/efetch.fcgi')||articleXml(url);
  const headers={Accept:xml?'application/xml, text/xml':'application/json','Accept-Encoding':'gzip',
    'User-Agent':'ResearchHub/1.0 (+mailto:cooperation@pengxc.com)'};
  const timeout=AbortSignal.timeout(alternateXml&&articleXml(url)?9000:receipt.index==='europepmc'?20000:15000);
  const deadline=signal?AbortSignal.any([signal,timeout]):timeout;
  await check();
  let abort;
  const aborted=new Promise((_,reject)=>{
    abort=()=>reject(deadline.reason);deadline.addEventListener('abort',abort,{once:true});
  });
  const trace={url:href,at:new Date().toISOString(),status:null};
  const read=async()=>{
    deadline.throwIfAborted();
    receipt.requests.push(trace);
    const beforeSend=async()=>{
      if(!fetchImpl&&receipt.index==='pubmed')await ncbiSlot(deadline);
      deadline.throwIfAborted();
      await check();
      deadline.throwIfAborted();
    };
    if(fetchImpl)await beforeSend();
    const res=await (fetchImpl??pinnedFetch)(href,{headers,redirect:'error',signal:deadline,check:beforeSend});
    trace.status=res.status;
    if(res.status!==200||res.redirected)invalid('RESEARCH_INDEX_HTTP');
    const type=res.headers.get('content-type')??'';
    if(!(xml?/^(?:application|text)\/xml(?:\s*;|$)/i:/^application\/json(?:\s*;|$)/i).test(type)){
      res.body?.destroy?.();invalid('RESEARCH_INDEX_MEDIA');
    }
    const chunks=[];let size=0;
    for await(const bytes of res.body){
      deadline.throwIfAborted();
      size+=bytes.byteLength;if(size>maxBytes)invalid('RESEARCH_INDEX_SIZE');
      chunks.push(bytes);
    }
    const payload=Buffer.concat(chunks);
    const raw=res.encoding==='gzip'?gunzipSync(payload,{maxOutputLength:maxBytes}):payload;
    trace.rawHash=digest(raw);
    const body=new TextDecoder('utf8',{fatal:true}).decode(raw);
    return xml?body:JSON.parse(body);
  };
  try{
    const data=await Promise.race([read(),aborted]);
    await check();
    deadline.throwIfAborted();
    return data;
  }catch(e){
    if(timeout.aborted)invalid('RESEARCH_INDEX_TIMEOUT');
    throw e;
  }finally{deadline.removeEventListener('abort',abort);}
}
