import React,{useEffect,useRef,useState} from 'react';
import {Button} from './Components.jsx';
import {fetchMyResearchOverview} from '../../src/my-research-api.js';
import {formalTasksUrl} from '../../src/formal-tasks-session.js';
import {studyTasksUrl} from '../../src/study-tasks-session.js';
import {myResearchDraftLink} from '../../src/my-research-draft-route.js';
import {myResearchReportPath} from '../../src/my-research-report-preview.js';
import PersonalReportPreview from './PersonalReportPreview.jsx';

const statuses={open:'待处理',in_progress:'进行中',blocked:'受阻'};
import {displayDate as date} from '../../src/display-date.mjs';

// Pagination lives inside the confirmed disclosure; no new page or workspace shell.
export default function PersonalRecordList({kind,data,unverified=false,onAccessLost}){
 const projectNames=new Map(data.studyGroups?.flatMap(g=>g.projects.map(p=>[p.id,p.name])));
 const initial=()=>({items:data[kind],page:data.pagination?.[kind]?.page??1,hasNext:data.pagination?.[kind]?.hasNext??false});
 const [state,setState]=useState(initial),[all,setAll]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [search,setSearch]=useState(''),[applied,setApplied]=useState('');
 const controller=useRef(null),sequence=useRef(0),retryPage=useRef(1),heading=useRef(null);
 useEffect(()=>{sequence.current++;controller.current?.abort();setState(initial());setSearch('');setApplied('');setAll(false);setBusy(false);setError('');return()=>{sequence.current++;controller.current?.abort();};},[data,kind]);
 async function read(page,taskSearch=applied){
  setApplied(taskSearch);setAll(true);
  controller.current?.abort();controller.current=new AbortController();const turn=++sequence.current;retryPage.current=page;setBusy(true);setError('');
  try{const value=await fetchMyResearchOverview({[kind==='drafts'?'draftPage':'taskPage']:page,taskSearch,signal:controller.current.signal});if(turn!==sequence.current)return;const pagination=value.pagination?.[kind];if(!pagination)throw new Error('列表分页暂不可用，请重新读取。');setState({items:value[kind],page:pagination.page,hasNext:pagination.hasNext});setAll(true);heading.current?.focus();}
  catch(e){if(turn===sequence.current&&e.name!=='AbortError'){setState(s=>({...s,items:[]}));setError(e.message);if([401,403].includes(e.status))onAccessLost?.(e);}}
  finally{if(turn===sequence.current)setBusy(false);}
 }
 return <div className="personal-records" aria-busy={busy}>
  {kind==='tasks'&&!unverified&&(data.tasks.length>0||all)&&<form className="personal-task-search" role="search" aria-label="搜索我的待办" onSubmit={e=>{e.preventDefault();if(!busy)void read(1,search.trim());}}>
   <input type="search" aria-label="搜索待办" maxLength={100} value={search} placeholder="任务名称、编号或课题" onChange={e=>setSearch(e.target.value)}/>
   <Button type="submit" aria-label="搜索待办任务" disabled={busy}>搜索</Button>
   {applied&&<Button type="button" disabled={busy} onClick={()=>{setSearch('');void read(1,'');}}>清除筛选</Button>}
  </form>}
  <span className="personal-record-position"  ref={heading} tabIndex={-1}>{all?`第 ${state.page} 页${kind==='tasks'?' · 最近创建优先':''}`:kind==='tasks'?'按截止时间排序':'最近更新'}</span>
  {error?<p role="alert">{error} <Button onClick={()=>void read(retryPage.current)}>重新读取</Button></p>:<>
   <ul className="record-list">{state.items.map(item=><li key={item.id}><div><b>{item.title}</b>
    {kind==='tasks'?<>{projectNames.get(item.researchProjectId)&&<small>{projectNames.get(item.researchProjectId)}</small>}<small>{statuses[item.status]??'状态待核对'}{item.dueAt?' · '+date(item.dueAt):' · 未设置截止时间'}</small>{item.studyId===null?<span>未关联执行研究，请联系负责人</span>:<a className="text-link" href={item.studyId?formalTasksUrl(item,item.id):studyTasksUrl({studyGroupId:item.studyGroupId,researchProjectId:item.researchProjectId},item.id)}>处理任务 →</a>}</>:<><small>v{item.version} · {date(item.updatedAt)}</small>{myResearchDraftLink(item)?<a className="text-link" href={myResearchDraftLink(item).href}>{myResearchDraftLink(item).label}</a>:<span>{item.workspace?.kind==='applicability'?'当前核对授权不可用':'此类草稿暂不支持打开'}</span>}{item.canOpenWorkspace!==false&&myResearchReportPath(item)&&<PersonalReportPreview key={item.id+':'+item.version} draft={item} onAccessLost={onAccessLost}/>}</>}
   </div></li>)}</ul>
   {!state.items.length&&<p>{unverified?'身份与记录尚未核验。':applied?'没有匹配的待办，请更换关键词或清除筛选。':all?'本页暂无记录，请返回上一页或重新读取。':kind==='tasks'?'当前没有分配给你的未关闭任务。':'暂无本人研究草稿。'}</p>}
  </>}
  {!unverified&&<nav className="personal-record-pager" aria-label={kind==='tasks'?'本人任务分页':'本人草稿分页'}>
   {!all?state.hasNext&&<Button aria-label={kind==='tasks'?'查看全部任务':'查看全部草稿'} disabled={busy} onClick={()=>void read(1)}>查看全部{kind==='tasks'?'任务':'草稿'}</Button>:<><Button aria-label="上一页" disabled={busy||state.page<=1} onClick={()=>void read(state.page-1)}>上一页</Button><Button aria-label="下一页" disabled={busy||!state.hasNext} onClick={()=>void read(state.page+1)}>下一页</Button></>}
   {busy&&<span role="status">正在读取…</span>}
  </nav>}
 </div>;
}
