import {coreDependencyRequire} from '../research-runtime/dependencies.mjs';
import {invalid} from './research-index-http.mjs';

const nodes=(tree,name)=>tree.filter(n=>Array.isArray(n[name]));
const branch=(tree,name)=>nodes(tree,name)[0]?.[name]??[];
const attr=(node,name)=>node[':@']?.['@_'+name];
const flatten=(tree,depth=0)=>{
  if(depth>32)invalid();
  return tree.map(node=>{
    if('#text' in node)return node['#text'];
    const tag=Object.keys(node).find(k=>Array.isArray(node[k]));
    if(!tag||['script','style'].includes(tag))return '';
    const value=flatten(node[tag],depth+1);
    return ['sup','sub'].includes(tag)?(tag==='sup'?'^':'_')+'('+value+')':value;
  }).join('');
};
const field=(tree,name)=>flatten(branch(tree,name)).trim();
const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function pubDate(tree){
  const year=field(tree,'Year'),month=field(tree,'Month'),day=field(tree,'Day');
  const index=months.indexOf(month);
  if(!/^\d{4}$/.test(year)||index<0&&!/^\d\d?$/.test(month)||!/^\d\d?$/.test(day))return '';
  const full=[year,String(index<0?month:index+1).padStart(2,'0'),day.padStart(2,'0')].join('-');
  return !Number.isNaN(Date.parse(full))&&new Date(full).toISOString().startsWith(full)?full:'';
}

// Restrict all lookups to the primary citation. A reference list can contain
// unrelated PMIDs and publication dates, and must not supply missing fields.
export function parsePubmedArticles(xml,ids){
  if(typeof xml!=='string'||/<!ENTITY|<!DOCTYPE[^>]*\[/i.test(xml)||(xml.match(/</g)||[]).length>100000)invalid();
  const source=xml.replace(/<!DOCTYPE[^>]*>/gi,'');
  const {XMLParser,XMLValidator}=coreDependencyRequire()('fast-xml-parser');
  if(XMLValidator.validate(source)!==true)invalid();
  const tree=new XMLParser({preserveOrder:true,ignoreAttributes:false,parseTagValue:false,trimValues:false,
    htmlEntities:true,processEntities:true}).parse(source);
  const rows=nodes(branch(tree,'PubmedArticleSet'),'PubmedArticle');
  if(!rows.length||rows.length>ids.length)invalid();
  const found=new Map();
  for(const row of rows){
    const citation=branch(row.PubmedArticle,'MedlineCitation'),meta=branch(row.PubmedArticle,'PubmedData');
    const article=branch(citation,'Article'),pmid=field(citation,'PMID');
    if(!ids.includes(pmid)||found.has(pmid))invalid('RESEARCH_INDEX_ID');
    const dates=[
      ...nodes(article,'ArticleDate').map(n=>pubDate(n.ArticleDate)),
      ...nodes(branch(meta,'History'),'PubMedPubDate')
        .filter(n=>['epublish','ppublish'].includes(attr(n,'PubStatus'))).map(n=>pubDate(n.PubMedPubDate)),
      pubDate(branch(branch(branch(article,'Journal'),'JournalIssue'),'PubDate')),
    ].filter(Boolean).sort();
    const doiNode=nodes(branch(meta,'ArticleIdList'),'ArticleId').find(n=>attr(n,'IdType')==='doi');
    const types=nodes(branch(article,'PublicationTypeList'),'PublicationType').map(n=>flatten(n.PublicationType));
    const text=nodes(branch(article,'Abstract'),'AbstractText').map(n=>flatten(n.AbstractText)).join(' ');
    found.set(pmid,{id:'PMID-'+pmid,pmid,url:'https://pubmed.ncbi.nlm.nih.gov/'+pmid+'/',
      title:field(article,'ArticleTitle'),text,date:dates[0]??'',types,doi:doiNode?flatten(doiNode.ArticleId):''});
  }
  return ids.map(id=>found.get(id)??null);
}
