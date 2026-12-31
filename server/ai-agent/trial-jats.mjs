import {assessPassages} from './trial-passages.mjs';
import {coreDependencyRequire} from '../research-runtime/dependencies.mjs';
import {invalid} from './research-index-http.mjs';

const nodes=(tree,tag)=>tree.filter(node=>Array.isArray(node[tag]));
const one=(tree,tag)=>{
 const matches=nodes(tree,tag);
 if(matches.length!==1)invalid('RESEARCH_INDEX_JATS');
 return matches[0][tag];
};
const attr=(node,name)=>node[':@']?.['@_'+name];
const normalize=value=>value.replace(/\s+/gu,' ').trim();
const skipped=new Set(['table-wrap','table','fig','ref-list','supplementary-material','boxed-text','script','style','fn','disp-formula','graphic']);
function flatten(tree,depth=0){
 if(depth>32)invalid('RESEARCH_INDEX_JATS');
 return tree.map(node=>{
  if('#text' in node)return node['#text'];
  const tag=Object.keys(node).find(k=>Array.isArray(node[k]));
  if(!tag||skipped.has(tag))return '\n';
  const value=flatten(node[tag],depth+1);
  return ['list-item','p','break'].includes(tag)?'\n'+value+'\n':value;
 }).join('');
}

function readBody(xml,{pmid,pmcid,manuscript=false,openArchive=false}){
 if(typeof xml!=='string'||xml.length>2097152||/<!ENTITY|<!DOCTYPE[^>]*\[/i.test(xml)||
   (xml.match(/</g)||[]).length>100000)invalid('RESEARCH_INDEX_JATS');
 const source=xml.replace(/<!DOCTYPE[^>]*>/gi,'');
 const {XMLParser,XMLValidator}=coreDependencyRequire()('fast-xml-parser');
 if(XMLValidator.validate(source)!==true)invalid('RESEARCH_INDEX_JATS');
 const tree=new XMLParser({preserveOrder:true,ignoreAttributes:false,parseTagValue:false,
  trimValues:false,htmlEntities:true,processEntities:true}).parse(source);
 const root=manuscript||openArchive?one(tree,'pmc-articleset'):tree;
 const article=one(root,'article');
 const type=attr(nodes(root,'article')[0],'article-type');
 if(type&&!['research-article','brief-report','article'].includes(type))invalid('RESEARCH_INDEX_JATS');
 const meta=one(one(article,'front'),'article-meta');
 const ids=name=>nodes(meta,'article-id').filter(n=>attr(n,'pub-id-type')===name)
  .map(n=>normalize(flatten(n['article-id'])));
 const primary=ids('pmid'),archive=[...ids('pmcid'),...ids('pmc').map(v=>'PMC'+v.replace(/^PMC/,''))];
 if(!/^[1-9]\d{0,10}$/.test(pmid)||!/^PMC[1-9]\d{0,10}$/.test(pmcid)||
  primary.length!==1||primary[0]!==String(pmid)||archive.length!==1||archive[0]!==pmcid)invalid('RESEARCH_INDEX_ID');
 if(openArchive&&(ids('manuscript-id').length||!nodes(article,'body').length))invalid('RESEARCH_INDEX_JATS');
 if(manuscript){
  if(!nodes(article,'body').length&&!nodes(meta,'abstract').length)invalid('RESEARCH_INDEX_JATS');
  if(!nodes(article,'body').length||!ids('manuscript-id').some(id=>/^[A-Z]+[0-9]+$/.test(id)))return null;
 }
 return one(article,'body');
}

// Only direct body sections and paragraphs supply evidence. Discussion is allowed
// for the authors' own stated limitations, never for extracting another trial's arms.
function collect(body){
 const rows=[];
 function visit(section,path=[],inherited='',role='',depth=0){
  if(depth>16)invalid('RESEARCH_INDEX_JATS');
  const title=normalize(flatten(nodes(section,'title')[0]?.title??[])).slice(0,110);
  const scope=title+' '+role;
  const current=title||role?[...path,title||role]:path;
  if(/references|bibliography|supplement|acknowledg|introduction|literature review|related work|prior studies/i.test(scope))return;
  let area=inherited;
  if(/limitations?\b/i.test(scope))area='limitations';
  else if(/discussion|conclusion/i.test(scope))area='discussion';
  else if(!area&&/methods?|methodology|trial design|participants?|patients?|interventions?|outcome measures?|randomi[sz]ation/i.test(scope))area='methods';
  else if(!area&&/results?|findings|participant flow/i.test(scope))area='results';
  let index=0;
  for(const item of section){
   if(item.sec){visit(item.sec,current,area,attr(item,'sec-type')??'',depth+1);continue;}
   if(!item.p)continue;
   index++;
   if(!area)continue;
   let limits=area==='limitations';
   for(const text of flatten(item.p).split(/\n/)){
    const paragraph=normalize(text);
    if(!paragraph||paragraph.length>30000)continue;
    for(const sentence of paragraph.split(/(?<!\b(?:Fig|Dr|Mr|al|e\.g|i\.e)\.)(?<=[.!?]|[.!?]\d{1,3}(?:,\d{1,3}){0,4}|[.!?][”’])\s+(?=[A-Z0-9“])/u)){
     // Keep only whole criteria at a list separator. Never cut off a negation
     // or truncate a sentence about allocation, a measurement or missingness.
     let quote=sentence;
     if(quote.length>400&&/inclusion criteria|eligible for inclusion|eligibility criteria/i.test(quote)){
      const endpoints=[...quote.slice(0,400).matchAll(/[,;] (?=\(\d+\))/g)];
      if(endpoints.length)quote=quote.slice(0,endpoints.at(-1).index);
     }
     if(area==='discussion'&&/\b(?:our study|this study|study|our trial) (?:has |had |have |is subject to )?(?:several |some |a few )?limitations?\b|^Several limitations|^There are (?:some |several )?limitations? to (?:our|this)/i.test(quote))limits=true;
     if(area==='discussion'&&!limits||quote.length<14||quote.length>400||
       /\b(?:previous|earlier|other|prior|another) (?:study|studies|trials?|research)|et al\./i.test(quote))continue;
     const location=current.join(' › ')+' · 第 '+index+' 段';
     rows.push({quote,location,title,area:limits?'limitations':area});
    }
   }
  }
 }
 visit(body);
 if(!rows.length)invalid('RESEARCH_INDEX_JATS');
 return rows;
}

export function extractJats(xml,ids){
 const body=readBody(xml,ids);
 if(!body)return null;
 const rows=collect(body);
 const result=assessPassages(rows);
 if(!result)invalid('RESEARCH_INDEX_JATS');
 return result;
}
