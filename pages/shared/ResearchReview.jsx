import {TrialAppraisal} from './TrialAppraisal.jsx';
import {trialReadout} from './trial-readout.js';
import {broaderMeasurementQuestion} from '../../src/syndrome-review-scope.js';
import {ReviewDiscovery} from './ReviewDiscovery.jsx';
import React,{useState} from 'react';
import {Button} from './Components.jsx';
import {openAgentProjectDraft} from '../../src/agent-project-origin.js';

const omissionLabels={missingOrUnmatchedRecord:'题录缺失或不匹配',title:'标题不完整或过长',dateUnverified:'日期无法核实',dateOutsideRange:'日期超出范围',designUnverified:'研究类型无法核实'};
function indexSummary(row){
 if(row.status==='failed')return '暂时无法读取';
 const parts=['命中 '+(row.total??'待核对')+' 条','通过校验 '+row.returned+' 条'];
 if(row.omitted>0){
  const reasons=Object.entries(omissionLabels).filter(([key])=>row.omissions?.[key]>0)
   .map(([key,label])=>label+' '+row.omissions[key]+' 条');
  parts.push('排除 '+row.omitted+' 条'+(reasons.length?'（'+reasons.join('、')+'）':''));
 }
 if(row.matchedButUnread>0)parts.push('本批未读 '+row.matchedButUnread+' 条');
 if(row.status==='partial')parts.push(row.unavailable&&row.matchedButUnread!=null?'检索中断，已保留部分结果':'仅展示部分结果');
 return parts.join('，');
}

const indexNames={europepmc:'Europe PMC',pubmed:'PubMed',trials:'临床试验登记'};
const designNames={rct:'随机对照试验','systematic-review':'系统评价'};
function BatchConditions({label,plan}){
 const {date,indexes,designs,limit}=plan;
 return <p><strong>{label}</strong> {date?date.start+' 至 '+date.end:'不限日期'} · {indexes.map(k=>indexNames[k]).join('、')} · {designs.length?designs.map(k=>designNames[k]).join('、'):'不限研究类型'} · 至多 {limit} 条</p>;
}
function BatchIdea({label,idea}){
 return <p><strong>{label}</strong> {idea?.question??'未形成可核对的研究设想'}
  {idea?.links.map(link=><a key={link.id} href={link.url} target="_blank" rel="noopener noreferrer"> 〔{link.id}〕{link.title}</a>)}
 </p>;
}
function BatchRange({range}){
 if(!range?.current)return null;
 const refs=list=>list.length?'（'+list.join('、')+'）':'';
 return <>
  {range.previous&&<BatchConditions label="上次" plan={range.previous}/>}
  <BatchConditions label="本次" plan={range.current}/>
  {range.previous&&<p>本批新见 {range.added.length} 条{refs(range.added)}，与上批重复 {range.repeated.length} 条{refs(range.repeated)}
    {range.conflicting.length>0&&<>，标识冲突待核对 {range.conflicting.length} 条{refs(range.conflicting)}</>}。仅对照两批列出的题录。</p>}
  {range.candidates&&<details><summary>对照两次待验证的研究设想与依据</summary>
   <BatchIdea label="上次" idea={range.candidates.before}/>
   <BatchIdea label="本次" idea={range.candidates.after}/>
  </details>}
  {range.unavailable&&<p>暂时无法核对上次检索，保留本次结果。</p>}
 </>;
}

export function ReviewOffer({message,action,disabled}){
 const offer=message.meta?.reviewOffer;
 const [used,setUsed]=useState(false);
 if(!offer||!action)return null;
 const design=offer.design===true;
 const focus=offer.evidenceFocus==='syndrome-measures';
 return <div className="research-review review-offer">
  <p>{design?'可按原问题讨论配对设计，无需联网。':offer.webTopic?'仅用公开主题查找网页资料，请先确认问题中没有私人信息。':<>
   {offer.expanded?'扩大“'+offer.topic+'”的检索范围至':focus?'可查':offer.date?'查询指定时段的研究可用':'查询公开研究可用'} {offer.scope.map(key=>indexNames[key]).join('、')}。{focus&&'不含中文专库。'}
  </>}可能消耗额度。</p>
  <div className="review-actions">
  <Button primary disabled={used||disabled} onClick={async()=>{
   if(await action(offer.expanded||message.content,!design))setUsed(true);
  }}>{design?(used?'已提交设计咨询':'按原问题咨询研究设计'):(used?'已提交公开检索':offer.retry?'重试本次公开检索':'仅本次检索公开资料')}</Button>
  {!design&&!offer.webTopic&&<details><summary>查看检索词</summary>{offer.date&&<p>{offer.date.start} 至 {offer.date.end}</p>}{offer.terms.map((g,i)=><p key={i}>{g.join(' / ')}</p>)}</details>}
  </div>
 </div>;
}

function FieldSentences({items}){
 const sentences=new Map();
 for(const item of items){
  if(!sentences.has(item.offset))sentences.set(item.offset,{...item,labels:[]});
  sentences.get(item.offset).labels.push(item.field);
 }
 return [...sentences.values()].map(({labels,offset,quote,mentions})=><div key={offset}>
  <b>{labels.join('、')}</b>
  {mentions?.length>0&&<div>原句提及 {mentions.join('、')}</div>}
  <p>{quote}</p>
 </div>);
}

function RequestedConditions({row,fields}){
 const matches=row.fields.filter(item=>fields.includes(item.field));
 const missing=fields.filter(name=>!matches.some(item=>item.field===name));
 return <>
  {missing.length>0&&<div>{missing.join('、')} · 选段未核实</div>}
  <FieldSentences items={matches}/>
 </>;
}

function SourceFields({row,observation}){
 const quote=observation?.quote??row.quote;
 const shownInFields=row.fields.some(field=>field.quote===quote&&(observation||field.field==='证候分组'));
 const [open,setOpen]=useState(observation?.withheld===true);
 return <details open={open} onToggle={event=>setOpen(event.currentTarget.open)}>
  <summary>核对原文与研究条件</summary>
  {observation?.withheld&&/\bno (?:statistically )?significant difference\b/i.test(quote??'')&&
   <p>原句含“未见统计学显著差异”的表述。请核对结局、分析人群和时点，不能据此认定等效。</p>}
  {quote&&!shownInFields&&<blockquote>{quote}</blockquote>}
  <FieldSentences items={row.fields}/>
  <small>未列出的条件在本次选段中未能核实。请以原文分组和单位为准。</small>
 </details>;
}

const trialFields=[['population','研究人群'],['intervention','干预组'],['comparator','对照组'],['outcomes','结局指标'],['limitations','研究局限']];
function TrialProfile({profile}){
 return <>
  {trialFields.map(([key,name])=><div key={key}><strong>{name}</strong>　{profile[key].label}</div>)}
  <details><summary>核对原文与研究条件</summary>
   {profile.passages.map(({start,quote},index)=><div key={start}>
    <small>{start===-1?'题名':trialFields.filter(([key])=>profile[key].refs.includes(index)).map(([,name])=>name).join('、')}</small>
    <blockquote>{quote}</blockquote>
   </div>)}
   <small>设计解读依据上述分组，其他未报告的条件请核对全文。</small>
  </details>
 </>;
}

function TrialExcerpt({row}){
 if(row.indirect&&row.fit)return <>仅供核对。{row.fit.reason}。</>;
 if(row.indirect)return <>仅供核对。研究人群、设计或摘要信息不足以支持直接比较。</>;
 const field=['分组与对照','人群','结局指标'].map(name=>row.fields.find(f=>f.field===name)).find(Boolean);
 return field?<><strong>摘要原句</strong>　{field.quote}</>:<>请打开来源核对分组和结局。</>;
}

export function ResearchReview({message,context}){
 const {webOutput:out,webEvidence}=message.meta?.provenance??{};
 const review=out?.review;
 const [error,setError]=useState(''),[busy,setBusy]=useState(false);
 if(!review||message.meta?.sourceStatus!=='snapshot')return null;
 const expand=broaderMeasurementQuestion(review,message.meta.reviewRange);
 const fields=review.requestedFields??[];
 const measurements=review.evidenceFocus==='syndrome-measures';
 const canTransfer=!review.evidenceFocus&&context?.sessionId&&review.rows.some(r=>r.summary);
 const methodPapers=measurements&&context?.sessionId&&message.meta.reviewPlanAllowed===true&&Array.isArray(message.meta.reviewPlanBasisIds)
  ?review.rows.filter(row=>row.quote&&row.summary&&row.methods?.length&&message.meta.reviewPlanBasisIds.includes(row.id)):[];
 const transfer=async plan=>{
  if(busy)return;
  setBusy(true);setError('');
  try{
   await openAgentProjectDraft({...context.scope,sessionId:context.sessionId,messageId:message.id,version:out.version},{plan});
  }catch(e){setError(e.message||'暂时无法核对来源，原回答已保留。');}finally{setBusy(false);}
 };
 return <section className="research-review" aria-label="文献比较与来源">
  <details open>
   <summary>文献比较与依据（{review.rows.length} 条）</summary>
   <div className="review-scroll" role="region" aria-label="文献比较表" tabIndex={0}>
    <table><thead><tr><th>文献与阅读范围</th><th>{review.narrative?'本批观察与原文':measurements?'测量方法与原文':fields.length?'条件原句与分组':review.trialEvidence?'摘要与依据':'研究方案与原文'}</th></tr></thead>
     <tbody>{review.rows.map(row=>{
      const s=webEvidence.sources.find(r=>r.id===row.id);
      if(!s)return null;
      const observation=review.narrative?.items.find(item=>item.id===row.id);
      const excluded=review.narrative&&!observation&&review.excludedSources?.find(line=>line.startsWith('〔'+row.id+'〕'));
      return <tr key={s.id}><td>
       <a href={s.url} target="_blank" rel="noopener noreferrer">〔{s.id}〕{s.title}</a>
       <div>{s.sourceName} · {s.date||'日期待核对'}</div>
       {row.fit&&!row.indirect&&<div>{row.fit.reason}</div>}
       <div>{[row.design,row.population,row.preprint?'预印本':''].filter(Boolean).join(' · ')} · {s.coverage==='registry'?'仅登记':s.coverage==='metadata'?'仅题录':'摘要选段'}</div>
      </td><td>{excluded?<><strong>未纳入综述</strong> · {excluded.slice(row.id.length+2)}</>:fields.length>0&&s.coverage==='abstract'
        ?<RequestedConditions row={row} fields={fields}/>
        :row.profile?<TrialProfile profile={review.profileVersion===2?trialReadout(row.profile):row.profile}/>:(review.trialEvidence||review.screenVersion>=1)&&!row.summary?<TrialExcerpt row={row}/>:row.summary||observation?.summary||(measurements?'仅作候选，未核实目标证候的测量方法。':'仅作候选，尚不能据此比较干预结果。')}
       {!row.profile&&s.coverage==='abstract'&&<SourceFields row={row} observation={observation}/>}
      </td></tr>;
     })}</tbody>
    </table>
   </div>
  </details>
  {(review.trialEvidence||review.frozen)&&context?.sessionId&&context.client&&out.version&&(review.frozen||review.rows.some(r=>r.profile))&&
   <TrialAppraisal key={[context.sessionId,message.id,out.version].join('/')} context={context} message={message}/>}
  {review.counts.length>0&&<details open={review.partial}><summary>检索范围与未读记录</summary>
   <BatchRange range={message.meta.reviewRange}/>
   {review.counts.map((r,i)=><div key={i}><p>{r.source} {r.design==='rct'?'随机对照试验':r.design==='systematic-review'?'系统评价':''} · {indexSummary(r)}</p>
    {r.queries?.length>0&&<details><summary>核对检索式和检索时间</summary>
     <p>{r.retrievedAt}</p>{r.queries.map((q,j)=><p key={j}>{q}</p>)}
    </details>}
   </div>)}
   <p>本批未列入 {review.excluded} 条。{Object.entries(review.exclusions??{}).map(([k,n])=>k+' '+n+' 条').join('，')} 数量按记录计算，同一试验可能有多篇论文。</p>
  </details>}
  {expand&&context?.search&&context.sessionId&&<MeasurementExpansion key={message.id} context={context} question={expand}/>}
  {!measurements&&<ReviewDiscovery context={context} message={message}/>}
  {methodPapers.length>0&&<div className="review-actions">
   <Button primary onClick={()=>transfer(true)} disabled={busy||context.disabled}>核对方案依据</Button>
   <span>{methodPapers.map(row=>'〔'+row.id+'〕'+row.methods.join('、')).join('、')}仅供分组与测量方法参考，不能据此确认辨证效度。</span>
  </div>}
  {canTransfer&&<div className="review-actions">
   <Button primary onClick={()=>transfer(false)} disabled={busy||context.disabled}>形成课题草稿</Button>
   {message.meta.reviewPlanAllowed===true&&<Button onClick={()=>transfer(true)} disabled={busy||context.disabled}>核对方案依据</Button>}
  </div>}
  {error&&<p role="alert">{error}</p>}
 </section>;
}

function MeasurementExpansion({context,question}){
 const [status,setStatus]=useState('ready');
 async function search(){
  if(status==='pending'||status==='sent')return;
  setStatus('pending');
  try{setStatus(await context.search(question,true)?'sent':'check');}
  catch{setStatus('check');}
 }
 return <div className="review-actions">
  <Button onClick={search} disabled={context.disabled||context.quotaBlocked||status!=='ready'}>{status==='sent'?'已提交扩展检索':status==='pending'?'正在提交…':'查找其他客观测量方法'}</Button>
  <span role="status">{status==='check'?'请先核对指令队列和会话记录，避免重复提交。':question+' 仍查原有两个公开索引，可能消耗额度。'}</span>
 </div>;
}
