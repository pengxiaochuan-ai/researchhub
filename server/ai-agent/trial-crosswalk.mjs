// Identifiers in references or titles alone are not evidence of a trial result.
// Keep source IDs and cross-references, never merge cohorts or infer outcomes.
const validNct=value=>/^NCT\d{8}$/.test(value);
const validPmid=value=>/^[1-9]\d{0,9}$/.test(value);

export function registryPublications(section){
 const source=section?.referencesModule?.references;
 if(!Array.isArray(source))return [];
 const entries=new Map();
 for(const ref of source){
  if(typeof ref?.pmid!=='string'||!validPmid(ref.pmid)||!['RESULT','DERIVED'].includes(ref.type))continue;
  if(!entries.has(ref.pmid)||ref.type==='RESULT')entries.set(ref.pmid,{pmid:ref.pmid,type:ref.type});
 }
 return [...entries.values()].sort((a,b)=>Number(b.type==='RESULT')-Number(a.type==='RESULT')).slice(0,20);
}

function mentions(s){
 if(s.coverage!=='abstract'||typeof s.text!=='string')return [];
 return [...new Set([...s.text.toUpperCase().matchAll(/\bNCT\d{8}\b/g)].map(m=>m[0]))].slice(0,12);
}
function registrationId(s){
 const id=s.recordId??s.id;
 return s.index==='trials'&&s.coverage==='registry'&&validNct(id)&&s.url==='https://clinicaltrials.gov/study/'+id?id:null;
}

// Prefer a verifiable pair while preserving the paper/registry balance.
export function prioritizeLinks(sources){
 const registrations=sources.filter(registrationId);
 const papers=sources.filter(s=>s.coverage!=='registry');
 const found=new Set();
 let first;
 // Keep the paper ranking so a metadata-only record cannot displace a readable pair.
 for(const p of papers)for(const r of registrations){
  const ref=r.publications?.find(x=>x.pmid===p.pmid);
  if(ref||mentions(p).includes(registrationId(r))){
   const priority=(p.coverage==='abstract'?3:0)+(ref?.type==='RESULT'?2:ref?1:0);
   if(!first||priority>first.priority)first={registration:r,paper:p,priority};
   found.add(r);found.add(p);
  }
 }
 if(!found.size)return;
 for(const isRegistry of [true,false]){
  const group=sources.filter(s=>(s.coverage==='registry')===isRegistry);
  // Both queues must start with the same link, even if every record
  // participates in a different pair and the two indexes sort oppositely.
  const head=isRegistry?first.registration:first.paper;
  const rank=row=>row===head?2:Number(found.has(row));
  group.sort((a,b)=>rank(b)-rank(a));
  let i=0;
  for(const [j,s] of sources.entries())if((s.coverage==='registry')===isRegistry)sources[j]=group[i++];
 }
}

export function trialCrosswalk(selected){
 const groups=new Map();
 const group=nct=>{
  if(!groups.has(nct))groups.set(nct,{nct,registration:null,links:[],outside:[]});
  return groups.get(nct);
 };
 const papers=selected.filter(s=>s.coverage!=='registry');
 for(const r of selected){
  const id=registrationId(r);
  if(!id)continue;
  const g=group(id);
  g.registration=r.id;
  g.outside=(r.publications??[]).filter(ref=>!papers.some(p=>p.pmid===ref.pmid));
 }
 const unlinked=[];
 for(const p of papers){
  const ids=new Set(mentions(p));
  const refs=new Map();
  for(const r of selected){
   const nct=registrationId(r);
   const ref=nct&&validPmid(p.pmid)&&r.publications?.find(v=>v.pmid===p.pmid);
   if(ref)refs.set(nct,ref.type);
  }
  const paper={id:p.id,pmid:validPmid(p.pmid)?p.pmid:null,doi:/^10\.\d{3,9}\/[a-z0-9./:_()+-]{1,175}$/i.test(p.doi??'')?p.doi:null};
  const keys=new Set([...ids,...refs.keys()]);
  if(!keys.size)unlinked.push(paper);
  for(const id of keys)group(id).links.push({...paper,mentions:ids.has(id),ref:refs.get(id)??null});
 }
 return {groups:[...groups.values()],unlinked};
}

const cite=p=>['〔'+p.id+'〕',p.pmid?'PMID '+p.pmid:'',p.doi?'DOI '+p.doi:''].filter(Boolean).join(' ');
const kind=type=>type==='RESULT'?'登记列为结果文献':'登记自动关联，需复核';
export function renderTrialCrosswalk(crosswalk){
 const lines=['**论文与试验登记核对**'];
 for(const g of crosswalk.groups){
  const label=g.nct+(g.registration?'〔'+g.registration+'〕':'（本批未读到对应登记）');
  const links=g.links.map(p=>cite(p)+'（'+[p.mentions?'摘要提及':'',p.ref?kind(p.ref):''].filter(Boolean).join('，')+'）');
  if(!links.length)links.push('本批没有可对照的论文');
  if(g.outside.length)links.push('另有未读线索 '+g.outside.slice(0,3).map(p=>'PMID '+p.pmid+'（'+kind(p.type)+'）').join('、')+(g.outside.length>3?'等':''));
  lines.push('- '+label+'　'+links.join('；'));
 }
 if(crosswalk.unlinked.length)lines.push('- 尚无明确登记关联　'+crosswalk.unlinked.map(cite).join('、'));
 if(!crosswalk.groups.some(g=>g.registration&&g.links.length))lines.push('本批未核实相同登记号的论文与登记配对。没有匹配不能说明试验未注册或尚未发表。');
 lines.push('同号报告并列核对，不能重复计入独立样本。摘要提及登记号可能是引用其他试验，须核对原文、受试者和随访时间。登记本身不能证明疗效。');
 return lines.join('\n');
}
