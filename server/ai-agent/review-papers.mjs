// Only the three public index record formats. Never expose arbitrary web pages,
// search terms, tools, provider text, or the private job payload.
const origins={
 europepmc:['Europe PMC',/^https:\/\/europepmc\.org\/article\/[A-Z]{2,6}\/[-a-zA-Z0-9_]{1,90}$/],
 pubmed:['PubMed',/^https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/[1-9]\d{0,9}\/$/],
 trials:['ClinicalTrials.gov',/^https:\/\/clinicaltrials\.gov\/study\/NCT\d{8}$/]
};
export function reviewPapers(sources){
 if(!Array.isArray(sources)||!sources.length||sources.length>40)return [];
 const items=[];
 for(const s of sources){
  const origin=Object.hasOwn(origins,s?.index)&&origins[s.index];
  if(!origin||typeof s.url!=='string'||!origin[1].test(s.url)||!/^W[1-9]\d?$/.test(s.id)||
    typeof s.title!=='string'||!s.title.trim()||s.title.length>1200||
    !['abstract','metadata','registry'].includes(s.coverage)||items.some(i=>i.id===s.id))return [];
  const abstract=s.coverage==='abstract'?s.text:'';
  if(typeof abstract!=='string'||abstract.length>6000)return [];
  items.push({id:s.id,title:s.title,url:s.url,source:origin[0],abstract,
   truncated:!!s.truncated,registry:s.coverage==='registry',comparison:!!s.comparisonOnly});
 }
 return items;
}
