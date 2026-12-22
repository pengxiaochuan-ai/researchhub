import React,{useEffect,useRef,useState} from 'react';
import {LiteratureMonitor} from './LiteratureMonitor.jsx';
import {Button} from './Components.jsx';

const names={europepmc:'Europe PMC',pubmed:'PubMed'};
const textFor=error=>({
 REVIEW_DISCOVERY_UNSUPPORTED:'这个问题的检索条件暂不能单独核实。请从原调研结果核对干预和对照。',
 REVIEW_DISCOVERY_SKILL:'当前账号无法同时查询两个文献库。',
 REVIEW_DISCOVERY_CHANGED:'来源或条件已变化。请重新核对检索范围。'
}[error?.code]??(error?.status===403?'当前无权使用该调研结果。':'暂时无法读取结果，请重新核对。'));
const pending=v=>v?.record?.state==='pending';
const number=n=>Number.isSafeInteger(n)?n:'未核实';
const dateText=iso=>iso&&new Date(iso).toLocaleString('zh-CN');
const flag={candidate:'相似对照，需核原文',different:'对照不同',unclear:'对照待核实'};

function failureReason(code){
 if(code==='RESEARCH_INDEX_DESTINATION')return '网络地址未能通过核对，未发出查询。请联系管理员核对索引连接。';
 if(code==='RESEARCH_INDEX_TIMEOUT')return '索引响应超时，请稍后重试。';
 return '索引未返回可核实的记录，稍后可重试。';
}

function Outcome({record}){
 const r=record?.result;
 if(!record)return null;
 if(record.state==='pending')return <p role="status">检索中。可以离开，重开本回答即可核对。</p>;
 if(record.state==='interrupted')return <p role="alert">上次检索中断，没有完成的结果。可重新发起。</p>;
 if(!r)return <p role="alert">上次检索未完成，无法比较。请核对来源后重试。</p>;
 return <div className="discovery-result">
  <p><strong>{r.status==='complete'?'已核对':r.status==='partial'?'部分检索未完成':'检索未完成'}</strong> · {dateText(record.at)}</p>
  {r.status==='failed'&&<p role="alert">{failureReason(r.receipts?.[0]?.reason)}</p>}
  {r.kind==='trend'?<>
   <div className="review-scroll" role="region" aria-label="分库年度变化" tabIndex={0}>
    <table><thead><tr><th>文献库</th><th>{r.years[0]} 年</th><th>{r.years[1]} 年</th><th>增减</th></tr></thead>
     <tbody>{r.trends.map(row=><tr key={row.index}><td>{names[row.index]}</td><td>{number(row.previous)}</td><td>{number(row.current)}</td><td>{row.change>0?'+':''}{number(row.change)}</td></tr>)}</tbody>
    </table>
   </div>
   <p>按各库收录记录计。两库可能有重复，同一研究也可能发表多篇。收录变化不能直接说明疗效。</p>
  </>:<>
   <p>与原设想逐篇核对。未检出同类对照，仍不能认定为首创。</p>
   {r.papers.map((paper,i)=><details key={paper.url+i}>
    <summary>{flag[paper.match]??'待核对'} · {paper.overlap?'原清单 '+paper.previousIds.join('、'):'原清单外'} · {paper.title}</summary>
    {paper.quote&&<blockquote>{paper.quote}</blockquote>}
    <p>{paper.date} · {(paper.indexes??[paper.index]).map(k=>names[k]).join('、')} · <a href={paper.url} target="_blank" rel="noopener noreferrer">核对来源</a></p>
   </details>)}
  </>}
  {r.status!=='failed'&&<details><summary>解读限制</summary>{r.limitations.map(line=><p key={line}>{line}</p>)}</details>}
  <details><summary>查看检索记录与范围</summary>
   {r.receipts.map((c,i)=><div key={i}><p>{names[c.index]} {c.year} · {c.status==='failed'?'读取失败':'命中 '+number(c.total)+' 条，读回 '+number(c.returned)+' 条'} · {dateText(c.retrievedAt)}</p>
    {c.status==='failed'?<p>{failureReason(c.reason)}</p>:<p>跨库重复 {number(c.crossDuplicates)} 条，标识冲突 {number(c.identifierConflicts)} 条。</p>}
    {(c.queries??[]).map(q=><p key={q}>{q}</p>)}
   </div>)}
  </details>
 </div>;
}

function Lookup({path,client,kind,disabled}){
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[data,setData]=useState(null),[error,setError]=useState('');
 const epoch=useRef(0),unknown=useRef(null),sending=useRef(false),visible=useRef(false);
 const read=async()=>{
  const id=++epoch.current;
  setBusy(true);setError('');
  try{
   const v=await client.get(path);
   if(epoch.current===id){
    if(unknown.current===v.record?.requestKey)unknown.current=null;
    setData(v);
   }
  }catch(e){if(epoch.current===id){setData(null);setError(textFor(e));}}
  finally{if(epoch.current===id)setBusy(false);}
 };
 useEffect(()=>{
  visible.current=open;
  if(open&&!sending.current)void read();
  if(!open){setData(null);setError('');}
  return ()=>{epoch.current++;visible.current=false;};
 },[open,path,client]);
 useEffect(()=>{
  if(!open||!pending(data)||busy||error)return;
  const timer=setTimeout(read,4300);return ()=>clearTimeout(timer);
 },[open,data,busy,error]);
 const confirm=async()=>{
  if(busy||sending.current||pending(data)||!data)return;
  sending.current=true;
  const requestKey=unknown.current??crypto.randomUUID();
  unknown.current=requestKey;
  const id=++epoch.current;
  setError('');setBusy(true);
  try{
   const v=await client.post(path,{requestKey,previewHash:data.previewHash,allowPublicSearch:true});
   unknown.current=null;
   if(epoch.current===id)setData(v);
  }catch(e){
   if([400,401,403,404,409,422].includes(e.status)){
    unknown.current=null;if(epoch.current===id){setData(null);setError(textFor(e));}
   }else if(epoch.current===id){await read();return;}
  }finally{
   sending.current=false;
   if(epoch.current===id)setBusy(false);
   else if(visible.current&&epoch.current>id+1)void read();
  }
 };
 const preview=data?.preview;
 return <details className="review-discovery" onToggle={event=>{if(event.target===event.currentTarget)setOpen(event.currentTarget.open);}}>
  <summary>{kind==='trend'?'按年度比较文献':'独立查新'}</summary>
  {error&&<p role="alert">{error}</p>}
  {error&&<Button disabled={busy} onClick={read}>重新核对</Button>}
  {busy&&!pending(data)&&<p role="status">{sending.current?'正在查询公开索引…':'正在核对范围…'}</p>}
  {preview&&<>
   <Outcome record={data.record}/>
   <p>{preview.topic} · {kind==='trend'?preview.years.join(' 与 ')+' 两个完整年度':preview.comparison+'，不限发表年份'}</p>
   <p>查询 Europe PMC 和 PubMed，按题名与摘要检索，不限研究类型。每库每期最多读回 10 条。</p>
   <details><summary>核对公开检索式</summary>{preview.queries.map((q,i)=><p key={i}>{names[q.index]} {q.year} · {q.query}</p>)}</details>
   {unknown.current&&!busy&&<p role="status">未核到本次结果。再次确认将沿用原请求。</p>}
   {!pending(data)&&<Button onClick={confirm} disabled={disabled||busy}>{data.record?'再次检索公开索引':'确认本次公开检索'}</Button>}
  </>}
 </details>;
}

export function ReviewDiscovery({context,message}){
 const {review,version}=message.meta.provenance.webOutput;
 if(!context?.client||!context.sessionId||!version||review.frozen||!review.counts?.length)return null;
 const base='/sessions/'+context.sessionId+'/review-discovery/'+message.id+'/'+version+'/';
 const hypothesis=review.hypothesis?.text??'';
 return <div>
  <LiteratureMonitor key={base+'monitor'} client={context.client} disabled={context.disabled} path={'/sessions/'+context.sessionId+'/literature-monitor/'+message.id+'/'+version}/>
  <Lookup key={base+'trend'} client={context.client} path={base+'trend'} kind="trend" disabled={context.disabled}/>
  {/抗抑郁药/.test(hypothesis)&&/联合|合用/.test(hypothesis)&&<Lookup key={base+'novelty'} client={context.client} path={base+'novelty'} kind="novelty" disabled={context.disabled}/>}
 </div>;
}
