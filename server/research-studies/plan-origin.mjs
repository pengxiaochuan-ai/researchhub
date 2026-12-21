import {hashText} from '../../scripts/knowledge-ai-contract.mjs';

const validDoi=/^10\.\d{4,9}\/[a-z0-9._;()/:+-]{1,140}$/i;
const validPmid=/^[1-9]\d{4,9}$/;
const normalized=s=>String(s??'').normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase();
export function planIdentifier(paper){
 const doi=normalized(paper?.doi).replace(/^https?:\/\/(?:dx\.)?doi\.org\//,'');
 if(validDoi.test(doi))return doi;
 const pmid=String(paper?.pmid??'');
 return validPmid.test(pmid)?pmid:null;
}

// A title-only match, or a DOI listed in another paper's references, is insufficient.
// The identifier must be present in a reviewed document whose own title matches.
export function matchingPlanHits(hits,paper){
 const identifier=planIdentifier(paper),title=normalized(paper?.title);
 if(!identifier||!title||!Array.isArray(hits)||hits.length>6)return [];
 const relevant=hits.filter(h=>{
  if(normalized(h.docTitle)!==title)return false;
  const text=normalized(h.snippet);
  if(validPmid.test(identifier))return [...text.matchAll(/(?:\bpmid\s*[:#]?\s*|pubmed\.ncbi\.nlm\.nih\.gov\/)(\d+)\b/g)].some(m=>m[1]===identifier);
  return [...text.matchAll(/(?:^|[^a-z0-9_.])(10\.\d{4,9}\/[a-z0-9._;()/:+-]+)/g)].some(m=>m[1]===identifier||m[1].replace(/[.;]$/,'')===identifier);
 });
 return new Set(relevant.map(h=>h.docId)).size===1?relevant:[];
}

export function previewHash(ref,paper,sources){
 return hashText(JSON.stringify([ref.originHash,planIdentifier(paper),sources.map(s=>[s.kbId,s.docId,s.chunkId,s.version,s.contentHash,s.chunkHash,s.docTitle])]));
}

export function validBoundPlanQuery(sources){
 const query=sources[0]?.planQuery;
 return typeof query==='string'&&(validDoi.test(query)||validPmid.test(query))&&sources.length>0&&sources.every(s=>s.agentBinding&&/^[a-f0-9]{64}$/.test(s.agentBinding)&&s.agentBinding===sources[0].agentBinding&&s.planQuery===query);
}
