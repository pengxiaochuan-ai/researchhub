// The same self-hosted BGE service as knowledge search. Only versioned guide
// text is cached. Queries, user identity, permissions and rankings never are.
function serviceEndpoint(url){
 try{
  const endpoint=new URL(url);
  if(!['https:','http:'].includes(endpoint.protocol)||endpoint.username||endpoint.password||endpoint.search||endpoint.hash)return null;
  endpoint.pathname=endpoint.pathname.replace(/\/+$/,'')+'/embed';
  return endpoint.href;
 }catch{return null;}
}

function unit(row,dimension){
 if(!Array.isArray(row)||row.length!==dimension||!row.every(Number.isFinite))throw Error('INVALID_GUIDE_VECTOR');
 const norm=Math.hypot(...row);
 if(!Number.isFinite(norm)||norm===0)throw Error('INVALID_GUIDE_VECTOR');
 return row.map(value=>value/norm);
}

export function createGuideVectors({url,fetchImpl=globalThis.fetch,timeoutMs=2000,dimension=512}={}){
 const endpoint=serviceEndpoint(url);
 const cache=new Map();
 async function embed(texts,isQuery){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),timeoutMs);
  try{
   const response=await fetchImpl(endpoint,{method:'POST',redirect:'error',signal:controller.signal,
    headers:{'content-type':'application/json'},body:JSON.stringify({texts,is_query:isQuery})});
   if(!response.ok)throw Error('GUIDE_EMBEDDING_FAILED');
   const data=await response.json();
   if(data?.dim!==dimension||!Array.isArray(data.embeddings)||data.embeddings.length!==texts.length)throw Error('INVALID_GUIDE_BATCH');
   return data.embeddings.map(row=>unit(row,dimension));
  }finally{clearTimeout(timer);}
 }

 // Short, similarly sized batches avoid padding every title to the longest
 // manual entry and let other readers use the shared embedding service.
 async function embedCorpus(texts){
  const rows=[];
  for(let i=0;i<texts.length;i+=32)rows.push(...await embed(texts.slice(i,i+32),false));
  return rows;
 }

 async function documents(topics){
  if(!endpoint||!Array.isArray(topics)||!topics.length||topics.length>512||
    topics.some(t=>typeof t?.id!=='string'||!t.id||typeof t.text!=='string'||!t.text.trim()))return [];
  const missing=[...new Set(topics.map(t=>t.text).filter(text=>!cache.has(text)))];
  if(missing.length){
   // Share the in-flight computation even for overlapping permission scopes.
   if(missing.length>32)missing.sort((a,b)=>a.length-b.length);
   const batch=embedCorpus(missing);
   for(const [i,text] of missing.entries()){
    const row=batch.then(rows=>rows[i]).catch(error=>{
     if(cache.get(text)===row)cache.delete(text);
     throw error;
    });
    cache.set(text,row);
   }
  }
  const rows=topics.map(t=>cache.get(t.text));
  while(cache.size>512)cache.delete(cache.keys().next().value);
  return Promise.all(rows);
 }

 async function search(query,topics){
  if(typeof query!=='string'||!query.trim())return [];
  try{
   // Cold indexing may finish in the background; never block a chat on a
   // full corpus rebuild or return a partial ranking from completed batches.
   const pending=documents(topics);
   let timer;
   const expiry=new Promise(resolve=>{timer=setTimeout(()=>resolve([]),timeoutMs);});
   const rows=await Promise.race([pending,expiry]).finally(()=>clearTimeout(timer));
   if(!rows.length)return [];
   const [q]=await embed([query],true);
   return rows.map((row,index)=>{
    const cosine=row.reduce((dot,n,i)=>dot+n*q[i],0);
    return {id:topics[index].id,score:Math.max(-1,Math.min(1,cosine))};
   }).sort((a,b)=>b.score-a.score).slice(0,5);
  }catch{return [];}
 }
 search.warm=async topics=>{
  try{return (await documents(topics)).length>0;}catch{return false;}
 };
 return search;
}
