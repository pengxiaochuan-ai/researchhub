import {matchRegister} from './trial-registry-excerpts.mjs';
import {readIndex,digest} from './research-index-http.mjs';
import {extractJats} from './trial-jats.mjs';

const root='https://www.ebi.ac.uk/europepmc/webservices/rest/';
const pmcPattern=/^PMC[1-9]\d{0,10}$/;
const fail=(status=409)=>{throw Object.assign(Error('TRIAL_REVIEW_CHANGED'),{code:'TRIAL_REVIEW_CHANGED',status});};
const compact=value=>String(value??'').replace(/<\/?(?:i|b|em|strong|sub|sup|span|u)>/gi,'').replace(/<\/?(?:p|br|h[1-6]|div)\s*\/?>/gi,' ').replace(/\s+/g,' ').trim();
const normalize=t=>compact(String(t).replace(/&lt;(?:\/)?(?:i|b|sub|sup)&gt;/gi,'')).toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const validId=x=>typeof x==='string'&&/^[\w-]{1,160}$/.test(x);

function papersOf(snapshot,ref,replay=false){
 const {sources,review,version}=snapshot??{};
 if(!(replay&&review?.frozen)&&(!review?.trialEvidence||review.frozen)||version!==ref.version||!Array.isArray(sources))fail();
 const papers=review.rows.filter(r=>r.profile||replay&&review.frozen&&sources.some(s=>s.id===r.id&&s.pmid)).map(({id})=>{
  const src=sources.find(s=>s.id===id);
  const pmid=src?.url?.match(/^https:\/\/(?:europepmc\.org\/article\/MED\/|pubmed\.ncbi\.nlm\.nih\.gov\/)([1-9]\d{0,8})\/?$/)?.[1];
  if(!pmid||src.pmid&&String(src.pmid)!==pmid)fail();
  return {id,pmid,title:src.title,doi:src.doi,ncbiAllowed:snapshot.ncbiAllowed===true};
 });
 if(!papers.length||papers.length>10||new Set(papers.map(p=>p.pmid)).size!==papers.length)fail();
 return papers;
}

// A result actually reported in the abstract is not proof it was prespecified.
const signals=[
 ['randomization','随机过程',/randomi[sz]|randomly|concealment/i,'核查序列生成、分配隐藏和基线差异。'],
 ['deviations','偏离预定干预',/nonadherence|adherence|intention.to.treat|per.protocol|cross.over/i,'核对实际接受的干预、交叉治疗及按分组分析。'],
 ['missing','缺失结局',/lost to follow|drop.?out|dropped (?:out|off)|cases? (?:was |were )?excluded|withdr|attrition|completed (?:the |all )?(?:trial|study|follow.up|assessments?)|missing (?:data|outcomes?)/i,'按组核对失访原因和纳入分析的人数。'],
 ['measurement','结局测量',/assessor|self.report|blind(?:ed|ing)?|mask(?:ed|ing)\b/i,'分别核对评估者盲法和自报结局的影响。'],
 ['reporting','选择性报告',/NCT\d{8}|ChiCTR|registration|registered|protocol\b/i,'对照注册和分析计划核实预设结局与时点。']
];
export function abstractSignals(raw){
 const blocks=String(raw??'').slice(0,40000).split(/<h4[^>]*>(.*?)<\/h4>/i);
 const sentences=[];
 for(let i=0;i<blocks.length;i+=2){
  const location=i?'摘要 · '+compact(blocks[i-1]).slice(0,70):'摘要';
  for(const quote of compact(blocks[i]).split(/(?<=[.!?])\s+(?=[A-Z0-9])/)){
   if(quote.length>=12&&quote.length<=400)sentences.push({location,quote});
  }
 }
 const domains=signals.map(([key,label,re,reason])=>{
  const candidates=sentences.filter(s=>!/(background|objective|introduction)/i.test(s.location)&&
   (!/conclusion/i.test(s.location)||key==='reporting')&&re.test(s.quote));
  const item=(['deviations','missing'].includes(key)&&candidates.find(s=>/results|findings/i.test(s.location)))||candidates[0];
  if(!item)return {key,label,assessment:'依据不足',reason};
  const line=item.quote;
  if(key==='randomization'&&!/sequence|concealment|sealed envelope|computer.generated/i.test(line))
   reason='仅凭随机分组描述无法核实序列生成和分配隐藏。';
  if(key==='measurement'&&/blind|mask/i.test(line))
   reason='需区分参与者、干预人员和评估者的盲法，并核对自报结局。';
  if(key==='missing'&&/\bno (?:drop.?outs?|losses)|no patients were lost/i.test(line))
   reason='摘要报告未脱落，仍需核对每个结局的实际测量人数。';
  if(key==='missing'&&/dropped (?:out|off)|cases? (?:was |were )?excluded/i.test(line))
   return {key,label,assessment:'需关注',reason:'摘要提到脱落或排除，请核对各组发生时间、原因和分析分母。',...item};
  if(key==='deviations'&&/intention.to.treat/i.test(line))
   reason='核对是否保留全部随机分配者，以及偏离方案后的分析方式。';
  if(key==='reporting')reason='登记信息不能证明按计划报告，请核对原始登记时间、结局与时点。';
  return {key,label,assessment:'有摘要线索，待核实',reason,...item};
 });
 const reported=sentences.filter(s=>/results|findings/i.test(s.location)&&/\b(?:scores?|scales?|questionnaire|frequency|index|quality of life|severity|rating|pain|latency|disability|duration|efficiency|intensity|PSQI|ISI)\b/i.test(s.quote)).slice(0,2);
 return {domains,reported};
}

export async function reviewFullText(papers,{check,fetchImpl}){
 const receipt={index:'europepmc',requests:[]};
 const signal=AbortSignal.timeout(46000);
 const read=async (url,index='europepmc',alternate)=>{
  for(let attempt=0;;attempt++){
   const attemptReceipt={index,requests:[]};
   try{return await readIndex(url,{check,receipt:attemptReceipt,signal,fetchImpl,alternateXml:!!alternate&&!attempt});}
   catch(e){
    const transientHttp=e.code==='RESEARCH_INDEX_HTTP'&&[500,502,503,504].includes(attemptReceipt.requests[0]?.status);
    if(attempt||signal.aborted||!transientHttp&&!['ECONNRESET','EAI_AGAIN','ETIMEDOUT','RESEARCH_INDEX_TIMEOUT'].includes(e.code))throw e;
    if(alternate){
     await check();
     url=alternate();index='pubmed';
    }else await new Promise(resolve=>setTimeout(resolve,400));
   }finally{receipt.requests.push(...attemptReceipt.requests);}
  }
 };
 const url=new URL(root+'search');
 url.search=new URLSearchParams({query:'SRC:MED AND ('+papers.map(p=>'EXT_ID:'+p.pmid).join(' OR ')+')',format:'json',pageSize:'10',resultType:'core'});
 let records;
 try{records=(await read(url)).resultList.result;}catch{await check();fail(503);}
 if(!Array.isArray(records))fail(503);
 const rows=papers.map(p=>{
  const matches=records.filter(t=>t.source==='MED'&&t.pmid===p.pmid&&t.id===p.pmid);
  const t=matches[0];
  const row={id:p.id,pmid:p.pmid,status:'unverified'};
  if(matches.length!==1||!normalize(t.title)||normalize(t.title)!==normalize(p.title)||
    p.doi&&t.doi&&p.doi.toLowerCase()!==t.doi.toLowerCase())return row;
  const pmcid=pmcPattern.test(t.pmcid)?t.pmcid:null;
  return {...row,pmcid,license:compact(t.license).slice(0,60),status:pmcid&&t.isOpenAccess==='Y'?'pending':pmcid&&p.ncbiAllowed?'archive':t.abstractText?'abstract':'metadata',
   registration:matchRegister(t),...abstractSignals(t.abstractText)};
 });
 const queue=rows.filter(r=>['pending','archive'].includes(r.status));
 async function worker(){
  while(queue.length){
   const row=queue.shift();
   try{
    const manuscript=row.status==='archive';
    const archiveUrl=()=>new URL('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc&id='+row.pmcid.slice(3)+'&retmode=xml');
    const permitted=papers.some(p=>p.pmid===row.pmid&&p.ncbiAllowed===true);
    let openArchive=false;
    const alternate=permitted?()=>{openArchive=true;return archiveUrl();}:undefined;
    const xml=manuscript?await read(archiveUrl(),'pubmed'):
      await read(new URL(root+row.pmcid+'/fullTextXML'),'europepmc',alternate);
    const result=extractJats(xml,{...row,manuscript,openArchive});
    if(openArchive)row.archiveSource='NCBI PMC';
    if(!result){row.status=records.find(t=>t.pmid===row.pmid).abstractText?'abstract':'metadata';continue;}
    row.fields=result.fields;row.domains=result.domains;row.status=manuscript?'manuscript':'fulltext';
    if(manuscript){
     // Author manuscripts may be available for mining only. Keep locations
     // and review signals, do not redistribute excerpts.
     for(const item of [...row.fields,...row.domains])delete item.quote;
    }
   }catch{
    await check();
    row.status='unavailable';
   }
  }
 }
 await Promise.all([worker(),worker(),worker()]);
 await check();
 return {rows,requests:receipt.requests,at:new Date().toISOString()};
}

export function createTrialAppraisal({transaction,snapshot,fetchImpl,library}){
 return async(user,ref,input)=>{
  if(!validId(ref.sessionId)||!validId(ref.messageId)||!/^[a-f0-9]{64}$/.test(ref.version))fail(400);
  if(library&&input?.library){
   return transaction(user,async tx=>{
    const papers=papersOf(await snapshot(tx,user,ref),ref,input.library==='read');
    return library(tx,user,ref,input,papers);
   });
  }
  if((input?.allowPublicSearch!==true&&input?.localPdf!==true)||Object.keys(input).length!==1)fail(400);
  const {tenantId,studyGroupId,researchProjectId,accountId}=user;
  const audit={tenantId,studyGroupId,researchProjectId,accountId,action:'hub.review.fulltext',target:digest(JSON.stringify(ref))};
  const access=async tx=>papersOf(await snapshot(tx,user,ref),ref);
  if(input.localPdf===true){
   // Local appraisal never accepts file data or user-supplied identifiers.
   return transaction(user,async tx=>{
    const papers=await access(tx);
    const rows=papers.map(({id,pmid,title,doi})=>({id,pmid,title,doi}));
    const meta={mode:'localPdf',at:new Date().toISOString(),articles:rows.map(({pmid})=>({pmid}))};
    await tx.auditLog.createMany({data:{...audit,meta}});
    return {rows,version:ref.version};
   });
  }
  const papers=await transaction(user,access);
  const verify=async tx=>{
   if(JSON.stringify(await access(tx))!==JSON.stringify(papers))fail();
  };
  const result=await reviewFullText(papers,{fetchImpl,check:()=>transaction(user,verify)});
  return transaction(user,async tx=>{
   await verify(tx);
   const meta={at:result.at,requests:result.requests,articles:result.rows.map(({pmid,status})=>({pmid,status}))};
   await tx.auditLog.createMany({data:{...audit,meta}});
   return result;
  });
 };
}
