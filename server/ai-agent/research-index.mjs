import {setTimeout as delay} from 'node:timers/promises';
import {registryPublications} from './trial-crosswalk.mjs';
import {safePublicQuery} from './smart-search-contract.mjs';
import {readIndex,invalid,digest} from './research-index-http.mjs';
import {parsePubmedArticles} from './research-index-pubmed.mjs';

const names={europepmc:'Europe PMC',pubmed:'PubMed',trials:'ClinicalTrials.gov'};
const designLabel={rct:'Randomized Controlled Trial','systematic-review':'Systematic Review'};
const validDate=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().startsWith(s);
// Strip known display markup only. Raw '<' and '>' can delimit independent
// scientific conditions, and are not reliable tag boundaries.
const clean=v=>typeof v==='string'?v.replace(/<\/?(?:h[1-6]|b|strong|em|i|u|p|br|span|sup|sub|div|a|ul|li|ol)\b[^>]{0,500}>/gi,' ')
  .replace(/&lt;\/?(?:i|b|em|strong|sup|sub)&gt;/gi,'')
  .replace(/\s+/g,' ').trim():'';
const urls={
  europepmc:'https://www.ebi.ac.uk/europepmc/webservices/rest/search',
  trials:'https://clinicaltrials.gov/api/v2/studies',
  pubmed:'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi',
  fetch:'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi',
};
const makeUrl=(source,params)=>{
  const u=new URL(urls[source]);
  u.search=new URLSearchParams(params).toString();return u;
};

function validate({terms,date,indexes,designs,limit}){
  const bad=()=>invalid('RESEARCH_INDEX_PLAN');
  if(!Array.isArray(terms)||terms.length<1||terms.length>5||!Number.isSafeInteger(limit)||limit<1||limit>10)bad();
  if(!Array.isArray(indexes)||!indexes.length||!Array.isArray(designs))bad();
  for(const [group,choices] of [[indexes,names],[designs,designLabel]]){
    if(group.some(v=>typeof v!=='string'||!Object.hasOwn(choices,v))||group.length!==new Set(group).size)bad();
  }
  if(date!=null&&(!validDate(date.start)||!validDate(date.end)||date.start>date.end))bad();
  let length=0;
  for(const group of terms){
    if(!Array.isArray(group)||group.length<1||group.length>12)bad();
    for(const term of group){
      if(typeof term!=='string'||!/^[A-Za-z][A-Za-z0-9 -]{1,90}$/.test(term)||term.trim()!==term||
        /\d{6}|\b(?:OR|NOT|AND|internal|private|secret|patient|subject|tenant|account|password|phone|email|hospital|name|address|DOB|MRN|token)\b/i.test(term))bad();
      safePublicQuery(term);length+=term.length;
    }
  }
  if(length>600)bad();
}
function compileQuery({terms,date},index,design,titleOnly=false){
  const term=t=>index==='pubmed'?'"'+t+'"[Title/Abstract]':index==='trials'?'"'+t+'"':(titleOnly?'TITLE':'TITLE_ABS')+':"'+t+'"';
  const clauses=terms.map(group=>'('+group.map(term).join(' OR ')+')');
  if(index==='trials')return clauses.map(group=>'('+['BriefTitle','Condition','InterventionName']
    .map(field=>'AREA['+field+']'+group).join(' OR ')+')').join(' AND ');
  if(date)clauses.push(index==='pubmed'?date.start.replaceAll('-','/')+':'+date.end.replaceAll('-','/')+'[Date - Publication]':
    'FIRST_PDATE:['+date.start+' TO '+date.end+']');
  if(design)clauses.push(index==='pubmed'?'"'+designLabel[design]+'"[Publication Type]':'PUB_TYPE:"'+designLabel[design]+'"');
  return clauses.join(' AND ')+(index==='europepmc'?' sort_date:y':'');
}
function pmc(row){
  const {source,id}=row??{};
  if(typeof source!=='string'||!/^[A-Z]{2,6}$/.test(source)||typeof id!=='string'||!/^[-a-zA-Z0-9_]{1,90}$/.test(id))return null;
  if(source==='MED'&&(!/^[1-9]\d{0,9}$/.test(id)||row.pmid&&id!==row.pmid))return null;
  return {id:source+'-'+id,title:row.title,text:row.abstractText,date:row.firstPublicationDate,types:row.pubTypeList?.pubType,
    pmid:source==='MED'?id:row.pmid,doi:row.doi,url:'https://europepmc.org/article/'+source+'/'+id};
}
function matchesTerms(fields,terms){
  return terms.every(group=>group.some(term=>{
    const pattern=new RegExp('(?:^|[^a-z0-9])'+term.replace(/[ -]+/g,'[ -]+')+'(?:$|[^a-z0-9])','i');
    return fields.some(value=>pattern.test(value));
  }));
}
function trial(row,terms){
  const section=row?.protocolSection,{nctId,briefTitle}=section?.identificationModule??{};
  if(typeof nctId!=='string'||!/^NCT\d{8}$/.test(nctId))return null;
  // ClinicalTrials.gov can match a secondary outcome alone. Check condition,
  // intervention and title before treating a registration as a candidate.
  const fields=[briefTitle,...(section.conditionsModule?.conditions??[]),
    ...(section.armsInterventionsModule?.interventions??[]).map(item=>item?.name)].map(clean);
  if(!matchesTerms(fields,terms))return null;
  const status=section?.statusModule;
  return {id:nctId,title:briefTitle,url:'https://clinicaltrials.gov/study/'+nctId,text:nctId+' '+clean(briefTitle),
    date:status?.studyFirstPostDateStruct?.date,registryStatus:clean(status?.overallStatus).slice(0,80),publications:registryPublications(section),types:[]};
}
function asSource(record,receipt,range){
  const skip=reason=>{
    receipt.omitted++;
    receipt.omissions[reason]=(receipt.omissions[reason]??0)+1;
    return null;
  };
  if(!record)return skip('missingOrUnmatchedRecord');
  const {index,design,sourceName}=receipt;
  const title=clean(record.title),abstract=clean(record.text),date=validDate(record.date)?record.date:'';
  if(!title||title.length>1200)return skip('title');
  if(range&&!date)return skip('dateUnverified');
  if(range&&(date<range.start||date>range.end))return skip('dateOutsideRange');
  const text=(abstract||title).slice(0,6000);
  const types=Array.isArray(record.types)?record.types.map(clean).filter(t=>t.length>0&&t.length<=100).slice(0,25):[];
  // A mention of an RCT in an abstract cannot certify that the article is an RCT.
  if(design&&!types.some(t=>t.toLowerCase()===designLabel[design].toLowerCase()))return skip('designUnverified');
  const row={id:record.id,index,design,sourceName,url:record.url,title,text,types,date,
    ...(index==='trials'&&{registryStatus:record.registryStatus,publications:record.publications}),
    pmid:/^[1-9]\d{0,9}$/.test(record.pmid??'')?String(record.pmid):'',
    doi:typeof record.doi==='string'&&/^10\.\d{3,9}\/[^\s<>"]{1,230}$/i.test(record.doi)?record.doi:'',
    truncated:abstract.length>text.length,coverage:index==='trials'?'registry':abstract?'abstract':'metadata'};
  return {...row,retrievedAt:new Date().toISOString(),contentHash:digest(JSON.stringify(row))};
}
async function page(plan,request,size,cursor){
  const {receipt}=request,{index}=receipt,query=receipt.queries.at(-1);
  const get=(source,params)=>readIndex(makeUrl(source,params),request);
  if(index==='europepmc'){
    const data=await get(index,{query,format:'json',resultType:'core',pageSize:size,...cursor&&{cursorMark:cursor}});
    return {total:data.hitCount,rows:data.resultList?.result?.map(pmc),next:data.nextCursorMark};
  }
  if(index==='trials'){
    const filter=plan.date?{'filter.advanced':'AREA[StudyFirstPostDate]RANGE['+plan.date.start+', '+plan.date.end+']'}:{};
    const data=await get(index,{'query.term':query,...filter,sort:'StudyFirstPostDate:desc',countTotal:true,
      fields:'NCTId,BriefTitle,OverallStatus,StudyFirstPostDate,Condition,InterventionName,ReferencesModule',pageSize:size,...cursor&&{pageToken:cursor}});
    // Only the first page includes totalCount, even with countTotal=true.
    return {total:data.totalCount??receipt.total,rows:data.studies?.map(row=>trial(row,plan.terms)),next:data.nextPageToken};
  }
  const common={db:'pubmed',tool:'researchhub'};
  const offset=cursor??0;
  const result=await get(index,{...common,retmode:'json',term:query,sort:'pub date',retmax:size,retstart:offset});
  const r=result.esearchresult,ids=r?.idlist;
  if(!Array.isArray(ids)||!/^\d{1,12}$/.test(r.count)||r.errorlist||r.ERROR||
     ids.length>size||ids.length!==new Set(ids).size||ids.some(id=>typeof id!=='string'||!/^[1-9]\d{0,9}$/.test(id)))invalid();
  if(request.pmids&&ids.some(id=>!request.pmids.includes(id)))invalid('RESEARCH_INDEX_ID');
  if(request.monitor&&String(r.retstart)!==String(offset))invalid('RESEARCH_INDEX_CURSOR');
  receipt.total??=Number(r.count);
  const rows=ids.length?parsePubmedArticles(await get('fetch',{...common,retmode:'xml',id:ids.join(',')}),ids):[];
  return {total:Number(r.count),rows,next:ids.length?offset+ids.length:null};
}

async function collect(plan,{index,design,singleQuery,pmids},budget,{signal,authorize,fetchImpl},mode='review'){
  const monitor=mode==='monitor';
  const comparablePage=mode==='comparison';
  const titleOnly=!singleQuery&&mode==='review'&&index==='europepmc'&&plan.terms.length>1;
  // A single RCT title search can read the existing cap in one trip.
  // Registry joins, comparisons, monitoring and multi-index plans keep their page policy.
  const batchRCT=titleOnly&&design==='rct'&&plan.indexes.length===1&&plan.designs.length===1;
  const query=singleQuery??compileQuery(plan,index,design,titleOnly);
  const scope=titleOnly?'title':index==='trials'?'registration':'title-abstract';
  const receipt={index,source:index,sourceName:names[index],design,query,queries:[query],scope,duplicates:0,
    status:'complete',reason:null,pages:0,total:null,returned:0,omitted:0,omissions:{},requests:[],retrievedAt:new Date().toISOString()};
  let accessError;
  const timedOut=()=>mode!=='review'&&signal?.aborted&&signal.reason?.name==='TimeoutError';
  const check=async()=>{
    signal?.throwIfAborted();
    try{if(await authorize({index,operation:'read'})!==true)invalid('HUB_NETWORK_DISABLED');}
    catch(e){accessError=e;throw e;}
    signal?.throwIfAborted();
    return true;
  };
  const request={receipt,check,fetchImpl,signal,monitor,pmids};
  const sources=[],seen=new Set();
  // A subscription starts at the newest window every day. A cursor belongs
  // to this read only and must never be carried into the next daily search.
  let cursor=monitor&&index==='europepmc'?'*':null,read=0;
  try{
    for(let n=0;n<2&&read<budget;n++){
      let size=Math.min(monitor?5:batchRCT&&n===0?20:10,budget-read);
      const {total,rows,next}=await page(plan,request,size,cursor).catch(async error=>{
        // No additional user command or provider attempt. The exact public
        // GET is pinned and re-authorised again. All attempts stay in the receipt.
        const status=receipt.requests.at(-1)?.status;
        const transient=['ECONNRESET','ETIMEDOUT','EAI_AGAIN','EPIPE','RESEARCH_INDEX_TIMEOUT'].includes(error?.code)||
          error?.code==='RESEARCH_INDEX_HTTP'&&[502,503,504].includes(status);
        if(plan.recoverRead&&batchRCT&&n===0&&!accessError&&transient){
          signal?.throwIfAborted();
          await delay(350,null,{signal});
          await check();
          return page(plan,request,size,cursor);
        }
        if(size<=10||accessError||!['RESEARCH_INDEX_SIZE','ERR_BUFFER_TOO_LARGE'].includes(error?.code))throw error;
        signal?.throwIfAborted();
        size=10;
        return page(plan,request,size,cursor);
      });
      if(!Number.isSafeInteger(total)||total<0||!Array.isArray(rows)||rows.length>size||total<rows.length)invalid();
      // A wider TITLE_ABS query subsumes title hits. Never sum the hit counts.
      if(n===0||!cursor)receipt.total=total;
      if(monitor&&(total!==receipt.total||rows.length!==Math.min(size,total-read))){
        invalid('RESEARCH_MONITOR_INCOMPLETE');
      }
      receipt.pages++;
      for(const raw of rows){
        const verified=!singleQuery||index==='trials'||raw&&matchesTerms([clean(raw.title),clean(raw.text)],plan.terms)&&
          (!pmids||pmids.includes(raw.pmid)&&(index!=='europepmc'||raw.id==='MED-'+raw.pmid));
        const row=asSource(verified?raw:null,receipt,plan.date);
        if(!row)continue;
        if(seen.has(row.id)){receipt.duplicates++;continue;}
        seen.add(row.id);sources.push(row);
      }
      read+=rows.length;
      // Discovery always uses a single bounded title/abstract page, including
      // indexes which do not return a cursor for the last page.
      if(comparablePage||singleQuery){
        if(total&&!read)invalid('RESEARCH_INDEX_RESPONSE');
        break;
      }
      if(monitor&&(receipt.omitted||receipt.duplicates)){
        invalid(receipt.omitted?'RESEARCH_INDEX_RECORD_OMITTED':'RESEARCH_MONITOR_INCOMPLETE');
      }
      if((monitor||batchRCT)&&read===budget)break;
      if(read>=total){
        // Use an otherwise unused page only if the title search was exhausted.
        // The second call changes the field, not the topic, dates or study type.
        if(n===0&&titleOnly&&sources.length<plan.limit&&read<budget){
          receipt.scope='title-then-abstract';
          receipt.queries.push(compileQuery(plan,index,design));
          continue;
        }
        break;
      }
      if(!rows.length||!next||next===cursor||index!=='pubmed'&&(typeof next!=='string'||next.length>1024||
        monitor&&/[\s\u0000-\u001f\u007f]/.test(next)))invalid('RESEARCH_INDEX_CURSOR');
      cursor=next;
    }
    if(receipt.omitted){receipt.status='partial';receipt.reason='RESEARCH_INDEX_RECORD_OMITTED';}
  }catch(e){
    if(accessError)throw accessError;
    if(!timedOut())signal?.throwIfAborted();
    receipt.status=sources.length?'partial':'failed';
    receipt.reason=timedOut()?'RESEARCH_INDEX_TIMEOUT':/^(?:RESEARCH_INDEX_[A-Z_]+|RESEARCH_MONITOR_INCOMPLETE)$/.test(e?.code)?e.code:'RESEARCH_INDEX_UNAVAILABLE';
  }
  // Preserve completed comparison pages on a caller deadline. Cancellation and
  // revoked access still reject the whole run, including any earlier results.
  if(timedOut()){
    if(await authorize({index,operation:'read'})!==true)invalid('HUB_NETWORK_DISABLED');
  }else await check();
  receipt.returned=sources.length;
  receipt.matchedButUnread=receipt.total===null?null:Math.max(0,receipt.total-read+receipt.duplicates);
  if(index==='pubmed')sources.sort((a,b)=>b.date.localeCompare(a.date));
  return {receipt,sources};
}

// A paired review gets the same two bounded pages as an ordinary index read.
// One is a subset of the other. Never add the two hit counts together.
async function collectLinked(plan,task,budget,options,pmids){
  const {index,design}=task;
  const broad=compileQuery(plan,index,design);
  const size=Math.min(10,Math.ceil(budget/2));
  const ids=pmids.slice(0,budget-size);
  const linked=index==='trials'?broad+' AND AREA[ReferenceType]RESULT':
    index==='pubmed'?broad+' AND ('+ids.map(id=>id+'[PMID]').join(' OR ')+')':
    broad.replace(/ sort_date:y$/,'')+' AND SRC:MED AND ('+ids.map(id=>'EXT_ID:'+id).join(' OR ')+') sort_date:y';
  const general=await collect(plan,{...task,singleQuery:broad},size,options);
  const targeted=await collect(plan,{...task,singleQuery:linked,...index!=='trials'&&{pmids:ids}},budget-size,options);
  const records=new Map(general.sources.map(s=>[s.id,s]));
  let overlap=0;
  for(const row of targeted.sources){
    if(records.has(row.id))overlap++;
    else records.set(row.id,row);
  }
  const [base,extra]=[general.receipt,targeted.receipt];
  const omissions={...base.omissions};
  for(const [key,count] of Object.entries(extra.omissions))omissions[key]=(omissions[key]??0)+count;
  const status=base.status==='complete'&&extra.status==='complete'?'complete':
    base.status==='failed'&&extra.status==='failed'?'failed':'partial';
  const receipt={...base,status,reason:[base,extra].find(r=>r.status==='failed')?.reason??base.reason??extra.reason,
    queries:[broad,linked],requests:[...base.requests,...extra.requests],pages:base.pages+extra.pages,
    duplicates:base.duplicates+extra.duplicates+overlap,returned:records.size,omissions,omitted:base.omitted+extra.omitted,
    matchedButUnread:base.total===null?null:Math.max(0,base.total-records.size),
    stages:[base,extra].map(({status,reason,total,returned,retrievedAt})=>({status,reason,total,returned,retrievedAt}))};
  return {sources:[...records.values()],receipt};
}

// Search each named index independently. A registration never substitutes for a
// failed paper search; publication-type restrictions apply only to papers.
export async function searchResearchIndexes(plan,{authorize,signal,fetchImpl}={}){
  if(typeof authorize!=='function')invalid('HUB_NETWORK_DISABLED');
  if(!plan||typeof plan!=='object')invalid('RESEARCH_INDEX_PLAN');
  // Snapshot approved parameters before the first async authorization check.
  const {terms,date,indexes,designs,limit}=plan;
  const recoverRead=plan.controlDesign===true||!!plan.openTrial;
  plan=structuredClone({terms,date,indexes,designs,limit,recoverRead});
  validate(plan);
  const tasks=plan.indexes.flatMap(index=>(index==='trials'||!plan.designs.length?[null]:plan.designs)
    .map(design=>({index,design})));
  const paired=limit>=2&&indexes.includes('trials')&&indexes.length>1;
  const options={authorize,signal,fetchImpl},results=[];
  const ordered=[...tasks.keys()];
  if(paired)ordered.sort((a,b)=>Number(tasks[b].index==='trials')-Number(tasks[a].index==='trials'));
  let pmids=[];
  for(const i of ordered){
    const task=tasks[i],registry=task.index==='trials';
    const budget=Math.min(20,Math.floor(40/tasks.length)+(i<40%tasks.length?1:0));
    const result=paired&&(registry||pmids.length)?await collectLinked(plan,task,budget,options,pmids):
      await collect(plan,task,budget,options);
    results[i]=result;
    if(paired&&registry){
      const refs=result.sources.flatMap(row=>row.publications);
      refs.sort((a,b)=>Number(b.type==='RESULT')-Number(a.type==='RESULT'));
      pmids=[...new Set(refs.map(ref=>ref.pmid))];
    }
  }
  return {sources:results.flatMap(r=>r.sources),receipts:results.map(r=>r.receipt)};
}

// Explicitly separate the comparison policy from the normal title-first review.
export function comparableIndexQuery({terms,index,date}){
  if(!['europepmc','pubmed'].includes(index))invalid('RESEARCH_INDEX_PLAN');
  const plan={terms,date,designs:[],indexes:[index],limit:10};
  validate(plan);
  return compileQuery(plan,index,null);
}
export async function readComparableIndex({terms,index,date},options){
  if(typeof options?.authorize!=='function')invalid('HUB_NETWORK_DISABLED');
  const plan=structuredClone({terms,date,designs:[],indexes:[index],limit:10});
  comparableIndexQuery({...plan,index});
  return collect(plan,{index,design:null},plan.limit,options,'comparison');
}

// Subscription consent binds the same title/abstract query and first ten hits.
// A split read must not change the date or search policy of review discovery.
export async function readMonitorIndex({terms,index},options){
  if(typeof options?.authorize!=='function')invalid('HUB_NETWORK_DISABLED');
  const plan=structuredClone({terms,date:null,designs:[],indexes:[index],limit:10});
  comparableIndexQuery({...plan,index});
  return collect(plan,{index,design:null},plan.limit,options,'monitor');
}
