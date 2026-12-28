import React,{useRef,useState} from 'react';
import {Button} from './Components.jsx';
import {visitStatus,date} from './CaptureVisit.jsx';
import {captureUrl} from '../../src/formal-capture-session.js';
import {filterVisitRows,visitCompletionNotice} from '../../src/capture-visit-list.js';

export default function CaptureVisitList({studyId,session}){
 const [query,setQuery]=useState('');
 const [pageError,setPageError]=useState('');
 const field=useRef(null);
 const page=session.view.visits;
 const more=!!page?.nextCursor;
 const rows=(page?.items??[]).map(v=>({
  id:v.id,
  title:v.subject.subjectId+' · '+v.visitPlan.name,
  summary:[
   visitStatus[v.status]||'状态待核对',
   visitCompletionNotice(v.completionIntegrity),
   v.scheduleState==='pending_anchor'?'等待安排':date(v.targetDate)
  ].filter(Boolean).join(' · ')
 }));
 const visible=filterVisitRows(rows,query);
 let count=more?'已加载 '+rows.length+' 次访视，仍有更多未加载。':
  rows.length?'共 '+rows.length+' 次访视。':'当前研究暂无可查看访视。';
 if(query.trim()){
  const matched=visible.length?'找到 '+visible.length+' 次访视。':
   more?'已加载记录中无匹配，请读取更多访视或更换条件。':'未找到匹配访视，请更换条件。';
  count=more?count+matched:matched;
 }
 return <>
  <a href={'/pages/s03/?'+new URLSearchParams({formalSubjects:'1',studyId})}>查看受试者列表</a>
  {(rows.length>1||more||query)&&<div className="ep-actions fc-visit-search">
   <label className="ep-label">查找访视
    <input ref={field} type="search" autoComplete="off" maxLength={200} value={query}
     placeholder="受试者编号、访视、状态或日期" onChange={e=>setQuery(e.target.value)}/>
   </label>
   {query&&<Button onClick={()=>{setQuery('');field.current.focus();}}>清除筛选</Button>}
  </div>}
  <p role="status">{count}</p>
  <ul className="fc-visit-list">{visible.map(({id,title,summary})=>
   <li key={id}><strong>{title}</strong><p>{summary}</p>
    <a href={captureUrl('s09',studyId,{visitId:id})} aria-label={'查看访视 · '+title}>查看访视</a>
   </li>)}</ul>
  {more&&pageError&&<p className="ep-error" role="alert">{pageError}</p>}
  {more&&<Button disabled={session.blocked} onClick={()=>void session.more('visits',setPageError)}>读取更多访视</Button>}
 </>;
}
