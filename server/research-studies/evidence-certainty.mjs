import {hashText} from '../../scripts/knowledge-ai-contract.mjs';

const schema='rh-excerpt-certainty.v1';
const fields=['population','intervention','comparator','outcome','timepoint'];
const domains=['bias','inconsistency','indirectness','imprecision','publication'];
const names=['偏倚风险','不一致性','间接性','不精确性','发表偏倚'];
const levels=['high','moderate','low','very_low'];
const points={none:0,serious:1,very_serious:2};
const states={submit:'pending',approve:'approved',return:'returned',withdraw:'withdrawn'};
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
const normalized=s=>s.normalize('NFKC').toLowerCase().replace(/\s+/gu,'');
const validId=id=>typeof id==='string'&&/^rh-certainty-[a-f0-9]{64}$/.test(id);
const actionName=action=>'certainty_'+action;

// This supports only explicit downgrades for independently confirmed randomized
// intervention trials. Missing information never becomes a zero-point judgment.
function gradeOf({confirmed,domains},selected){
 const ungradedReasons=[];
 if(!confirmed)ungradedReasons.push('尚未确认随机干预试验的独立性、可比性和材料完整性。');
 if(selected.some(s=>s.located!==5))ungradedReasons.push('有研究的单篇偏倚评价存在未判断项。');
 domains.forEach((d,i)=>{if(d.judgement==='unknown')ungradedReasons.push(names[i]+'依据不足。');});
 if(ungradedReasons.length)return {grade:'ungraded',ungradedReasons};
 const total=domains.reduce((n,d)=>n+points[d.judgement],0);
 return {grade:levels[Math.min(total,levels.length-1)],ungradedReasons};
}

function command(body,anchor,assess,invalid){
 const text=(v,min=4,max=400)=>{
  if(typeof v!=='string'||v.length>max||v.trim().length<min||
   /[\u0000-\u0009\u000b-\u001f\u007f\ud800-\udfff<>@]|https?:|\d{11}|病历号|住院号|患者姓名|受试者编号/iu.test(v.normalize('NFKC'))||
   assess(v.normalize('NFKC')).level!=='allow')invalid('请填写研究层面的依据，核对长度并去除身份和联系信息。');
  return v.trim();
 };
 const short=v=>text(v,2,100);
 const {action,revision,id}=body??{};
 if(typeof action!=='string'||!Object.hasOwn(states,action)||!Number.isSafeInteger(revision)||revision<0)
  invalid('请重新核对分级操作和修订号。');
 if(action!=='submit'){
  if(!exact(body,['action','revision','id','reviewNote'])||!validId(id)||revision===0)invalid('请核对分级记录和复核意见。');
  return {action,id,revision,reviewNote:text(body.reviewNote)};
 }
 if(!exact(body,['action','revision',...fields,'confirmed','domains','studies',...revision?['id']:[]])||
  revision&&!validId(id)||typeof body.confirmed!=='boolean')invalid('请核对研究问题、确认状态与当前版本。');
 if(!Array.isArray(body.studies)||body.studies.length<2||body.studies.length>10)invalid('请选择 2 至 10 项独立研究。');
 const studies=body.studies.map(s=>{
  if(!exact(s,['docId','stamp','revision','outcomeLabel','trialId','basis'])||
     typeof s.docId!=='string'||!/^rh-excerpt-[a-f0-9]{64}$/.test(s.docId)||typeof s.stamp!=='string'||!/^[a-f0-9]{64}$/.test(s.stamp)||
     !Number.isSafeInteger(s.revision)||s.revision<2)invalid('请核对每篇摘录的批准版本。');
  return {...s,outcomeLabel:short(s.outcomeLabel),trialId:short(s.trialId),basis:text(s.basis)};
 });
 if(!studies.some(s=>s.docId===anchor))invalid('请选择当前摘录已复核的结局。');
 const trials=studies.map(s=>normalized(s.trialId).replace(/[._\-\u2010-\u2015]/gu,''));
 if(trials.includes('')||new Set(trials).size!==studies.length||new Set(studies.map(s=>s.docId)).size!==studies.length)
  invalid('同一试验或同篇文献不可重复纳入，请核对试验标识。');
 if(!Array.isArray(body.domains)||body.domains.length!==domains.length)invalid('请逐项填写五个方面的判断。');
 const judgments=domains.map((domain,i)=>{
  const d=body.domains[i];
  if(!exact(d,['domain','judgement','reason'])||d.domain!==domain||typeof d.judgement!=='string'||
    !(Object.hasOwn(points,d.judgement)||d.judgement==='unknown'))invalid('请逐项选择降级程度，依据不足时请选择无法判断。');
  return {domain,judgement:d.judgement,reason:text(d.reason)};
 });
 return {action,revision,...revision?{id}:{},...Object.fromEntries(fields.map(k=>[k,short(body[k])])),
  studies,confirmed:body.confirmed,domains:judgments};
}

function distinctReports(selected,invalid){
 const known=new Set();
 for(const item of selected){
  // The DOI takes precedence in the display label. A PubMed or Europe PMC
  // record URL may still reveal a duplicate PMID under a different DOI.
  const pmid=item.url.match(/^https:\/\/(?:pubmed\.ncbi\.nlm\.nih\.gov\/|europepmc\.org\/article\/MED\/)([1-9]\d{4,9})\/?$/)?.[1];
  const keys=new Set([normalized(item.label),item.url,...pmid?['pmid:'+pmid]:[]]);
  for(const key of keys){
   if(known.has(key))invalid('纳入的文献具有重复的 PMID、DOI 或来源链接，请按独立试验核对。');
   known.add(key);
  }
 }
}

// Called exclusively within withCurrentKnowledgeRead, after reauthorizing the
// shared library and rebuilding its approved outcome candidates. Audit rows
// store version pins and decisions, never a copy of the original quotations.
export async function certaintyHistory({tx,scope,accountId,admin,source,candidates,body,assess,canonical,error}){
 const hash=value=>hashText(canonical(value));
 const invalid=message=>{throw error('CERTAINTY_INVALID',message,400);};
 const stale=()=>{throw error('CERTAINTY_CHANGED','分级、原文或单篇复核版本已变化，请重新核对当前记录。');};
 const denied=()=>{throw error('CERTAINTY_FORBIDDEN','请由另一位有权管理员复核，仅原作者可以提交修订。',403);};
 const query={...scope,target:'excerpt-certainty:'+source.stamp};
 const select=studies=>studies.map(s=>candidates.find(c=>c.docId===s.docId&&c.outcomeLabel===s.outcomeLabel&&
  c.revision===s.revision&&c.stamp===s.stamp));
 const records=new Map(),requests=new Set();
 function apply(actor,action,meta){
  if(!actor||!meta?.decision)stale();
  const {decision,digest,...base}=meta;
  const {id,revision,action:op,...content}=decision;
  if(base.schemaVersion!==schema||base.anchor!==source.stamp||!validId(id)||!Object.hasOwn(states,op)||
    action!==actionName(op)||digest!==hash([actor,base,decision]))stale();
  const prev=records.get(id);
  if(base.previous!==(prev?.digest??null)||revision!==(prev?.revision??0))stale();
  const next={id,revision:revision+1,digest,state:states[op],pins:base.pins};
  if(op==='submit'){
   if(prev&&prev.author!==actor)denied();
   if(prev&&!['returned','withdrawn'].includes(prev.state))stale();
   records.set(id,{...next,author:actor,content});
  }else{
   if(!prev||prev.pins!==base.pins||prev.state!==(op==='withdraw'?'approved':'pending'))stale();
   if(prev.author===actor)denied();
   records.set(id,{...prev,...next,reviewNote:content.reviewNote});
  }
  requests.add(hash([actor,decision]));
 }
 const logs=await tx.auditLog.findMany({where:query,select:{action:true,accountId:true,meta:true}});
 for(const row of logs.sort((a,b)=>a.meta?.decision?.revision-b.meta?.decision?.revision))apply(row.accountId,row.action,row.meta);
 function current(record){
  const selected=select(record.content.studies);
  return selected.every(Boolean)&&hash(selected)===record.pins?selected:null;
 }
 let activeId;
 if(body!==undefined){
  const decision=command(body,source.binding.docId,assess,invalid);
  if(decision.action!=='submit'&&!admin)denied();
  // Derive the first request's identity on the server. Replaying the same
  // submission after a lost response cannot create a second record.
  decision.id??='rh-certainty-'+hash([schema,source.stamp,accountId,decision]);
  activeId=decision.id;
  const prior=records.get(activeId);
  if(prior&&!current(prior))stale();
  if(!requests.has(hash([accountId,decision]))){
   let pins=prior?.pins;
   if(decision.action==='submit'){
    const selected=select(decision.studies);
    if(!selected.every(Boolean))stale();
    distinctReports(selected,invalid);
    pins=hash(selected);
   }else if(!prior)stale();
   const base={schemaVersion:schema,anchor:source.stamp,pins,previous:prior?.digest??null};
   const meta={...base,decision,digest:hash([accountId,base,decision])},action=actionName(decision.action);
   apply(accountId,action,meta);
   await tx.auditLog.createMany({data:{...query,accountId,action,meta}});
  }
 }
 const entries=[];
 for(const record of records.values()){
  const {id,revision,state,author,content,reviewNote}=record,mine=author===accountId;
  if(!mine&&!admin&&state!=='approved')continue;
  const selected=current(record);
  if(!selected)continue;
  const entry={id,revision,state,...content,...gradeOf(content,selected),mine,canReview:admin&&!mine&&state==='pending',
   canWithdraw:admin&&!mine&&state==='approved',...reviewNote?{reviewNote}:{}};
  if(id===activeId)entries.unshift(entry);else entries.push(entry);
 }
 return {candidates,entries};
}
