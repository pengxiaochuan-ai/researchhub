import {previewReviewDiscovery} from './review-discovery.mjs';
import {comparableIndexQuery,readComparableIndex} from './research-index.mjs';
import {digest} from './research-index-http.mjs';
import {routeDigest} from './skill-routing.mjs';

const unsupported=()=>{throw Object.assign(Error('REVIEW_DISCOVERY_UNSUPPORTED'),{code:'REVIEW_DISCOVERY_UNSUPPORTED',status:422});};
const changed=()=>{throw Object.assign(Error('RESEARCH_MONITOR_CHANGED'),{code:'RESEARCH_MONITOR_CHANGED',status:409});};
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const full=state=>state.identities.length>256||
 state.identities.reduce((n,r)=>n+r.urls.length,0)>512||Buffer.byteLength(JSON.stringify(state))>65536;

// Retain only linkage keys. A later entry might add a DOI to a PMID-only
// result, or a second index URL to a known DOI. Never match by title.
function identity(row){
 const pmid=String(row?.pmid??'').trim();
 const doi=String(row?.doi??'').trim().toLowerCase().replace(/^https?:\/\/(?:dx\.)?doi\.org\//,'');
 const url=row?.url;
 return {
  pmid:/^[1-9]\d{0,9}$/.test(pmid)?pmid:'',
  doi:/^10\.\d{3,9}\/[^\s<>"]{1,230}$/.test(doi)?digest(doi):'',
  urls:typeof url==='string'&&url.startsWith('https://')&&url.length<=2048?[digest(url)]:[],
 };
}
function merge(identities,row){
 const key=identity(row);
 if(!key.pmid&&!key.doi&&!key.urls.length)return null;
 const matches=identities.filter(p=>key.pmid&&p.pmid===key.pmid||key.doi&&p.doi===key.doi||p.urls.includes(key.urls[0]));
 if(!matches.length){identities.push(key);return key;}
 const [stored]=matches;
 if(matches.length>1||key.pmid&&stored.pmid&&key.pmid!==stored.pmid||key.doi&&stored.doi&&key.doi!==stored.doi)return null;
 stored.pmid||=key.pmid;stored.doi||=key.doi;
 if(key.urls.length&&!stored.urls.includes(key.urls[0]))stored.urls.push(key.urls[0]);
 return stored;
}

function prepare(snapshot){
 const {plan,review,sources,version}=snapshot??{};
 if(!hash(version)||!plan||!review||review.frozen||review.topic!==plan.topic||
    !Array.isArray(sources)||!sources.length||sources.length>10)unsupported();
 // Use the same controlled vocabulary as discovery. The subscription preview
 // explicitly approves two fresh, date-unrestricted title/abstract queries.
 const {terms,indexes,topic}=previewReviewDiscovery({kind:'trend',plan,asOf:new Date().toISOString().slice(0,10)});
 const queries=indexes.map(index=>({index,query:comparableIndexQuery({index,terms,date:null})}));
 const baseline=[];
 for(const row of sources)if(!merge(baseline,row))unsupported();
 return {preview:{topic,queries},terms,version,baseline};
}
export const monitorPreview=snapshot=>prepare(snapshot).preview;

// Postgres JSON may reorder object keys. Check the stable digest, scope and
// bounds before any network I/O. Never silently reset a damaged history.
function restore(previous,version,baseline){
 if(previous===null)return baseline;
 const {identities,checksum}=previous;
 if(previous.version!==version||!Array.isArray(identities)||!identities.length||
    !identities.every(i=>i&&Array.isArray(i.urls)&&i.urls.every(hash))||
    full(previous)||checksum!==routeDigest({version,identities}))changed();
 return structuredClone(identities);
}

function receiptFor(r){
 const {index,sourceName,query,status,total,returned,omitted,duplicates,matchedButUnread,requests,retrievedAt}=r;
 const receipt={index,sourceName,query,status,reason:r.reason??null,total,returned,omitted,duplicates,
  matchedButUnread,requests,retrievedAt,identifierConflicts:0,crossDuplicates:0,known:0,metadataOnly:0,undated:0};
 // More hits beyond the agreed first page are expected. Missing records
 // within that page must not become an authoritative empty/short result.
 if(status==='complete'&&returned!==Math.min(total,10)){
  receipt.status='partial';receipt.reason='RESEARCH_MONITOR_INCOMPLETE';
 }
 return receipt;
}

export async function monitorCycle({snapshot,previous=null,authorize,signal,fetchImpl}){
 const {version,terms,preview,baseline}=prepare(snapshot);
 const identities=restore(previous,version,baseline),prior=new Set(identities);
 const receipts=[],added=[],thisRun=new Map();
 for(const {index} of preview.queries){
  const batch=await readComparableIndex({terms,index,date:null},{authorize,signal,fetchImpl});
  const receipt=receiptFor(batch.receipt);
  receipts.push(receipt);
  for(const {title,url,date,doi,pmid,coverage} of batch.sources){
   // PostgreSQL JSON cannot store NUL or unpaired surrogates. Keep the
   // receipt but do not turn a damaged citation into a successful check.
   if(/[\u0000\ud800-\udfff]/u.test(title+doi)){
    receipt.omitted++;receipt.status='partial';receipt.reason??='RESEARCH_INDEX_RECORD_OMITTED';continue;
   }
   if(!date)receipt.undated++;
   if(coverage==='metadata')receipt.metadataOnly++;
   const key=merge(identities,{url,doi,pmid});
   if(!key){
    receipt.identifierConflicts++;receipt.status='partial';receipt.reason??='RESEARCH_INDEX_IDENTITY_CONFLICT';continue;
   }
   if(thisRun.has(key)){
    if(thisRun.get(key)===index)receipt.duplicates++;
    else receipt.crossDuplicates++;
    continue;
   }
   thisRun.set(key,index);
   if(prior.has(key))receipt.known++;
   else {
    const chars=Array.from(title);
    added.push({index,title:chars.length>240?chars.slice(0,240).join('')+'…':title,url,date,pmid,doi});
   }
  }
 }
 const skip=(status,reason)=>({status,reason,receipts,added:[],seen:previous});
 const problem=receipts.find(r=>r.status!=='complete');
 if(problem)return skip(receipts.every(r=>r.status==='failed')?'failed':'partial',problem.reason);
 const seen={version,identities,checksum:routeDigest({version,identities})};
 if(full(seen)||Buffer.byteLength(JSON.stringify(added))>32768)return skip('limit','RESEARCH_MONITOR_LIMIT');
 return {status:'complete',reason:null,receipts,added,seen};
}
