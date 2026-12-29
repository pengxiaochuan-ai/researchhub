import React from 'react';
import {Button} from './Components.jsx';
import {researchProjectUrl} from '../../src/research-projects-session.js';
import {projectDirectoryStatus} from '../../src/research-directory-session.js';
import {useProjectCleanup} from './ProjectCleanup.jsx';
import './research-projects.css';

export default function ProjectDirectory({directory,query='',onQuery,routeError}){
 const cleanup=useProjectCleanup(directory);
 const ready=directory.kind==='ready'&&!routeError;
 return <main className="platform-main real-workspace-entry rh-research-projects"><div className="wf-content"><section className="wf-panel" aria-busy={directory.kind==='loading'||directory.refreshing}>
  <div className="rh-directory-heading"><h2>课题目录</h2>{ready&&<span aria-live="polite">共 {directory.total} 项</span>}</div>
  <div className="wf-toolbar"><label htmlFor="research-project-search">搜索课题<input id="research-project-search" value={query} maxLength={200} onChange={event=>onQuery(event.target.value)} placeholder="课题名称或研究问题"/></label>{ready&&directory.capabilities.canCreateProject&&<Button primary onClick={()=>location.assign(researchProjectUrl())}>新建课题</Button>}</div>
  {cleanup.feedback}
  {(routeError||directory.message)&&<p role="alert">{routeError||directory.message}</p>}{directory.kind==='loading'&&<p role="status">正在读取当前账号的课题…</p>}{!routeError&&['error','restricted'].includes(directory.kind)&&<Button onClick={directory.retry}>重新读取</Button>}
  {ready&&<><ul className="wf-list rh-directory-list">{directory.items.map(item=><li key={item.key} data-directory-key={item.key} data-project-intent-id={item.intentId} data-execution-project-id={item.executionProjectId}>
   <strong>{item.title}</strong><small>{[item.studyGroupName,projectDirectoryStatus(item),new Date(item.updatedAt).toLocaleDateString('zh-CN')].filter(Boolean).join(' · ')}</small>{item.summary&&<p className="rh-directory-summary">{item.summary}</p>}
   <div className="rh-project-links">
    <a href={item.links.primary}>{item.capabilities.canOpenStudy?'进入研究概览':item.capabilities.canEdit&&item.status==='draft'?'继续编辑课题':'查看课题'}</a>
    {item.links.design&&<a href={item.links.design}>研究方案草稿</a>}
    {item.links.edit&&item.links.edit!==item.links.primary&&<a href={item.links.edit}>查看与编辑</a>}
    {cleanup.action(item)}
   </div>
  </li>)}</ul>{!directory.items.length&&<p role="status">{query.trim()?'未找到匹配课题。':'尚无可查看的课题，可新建并保存研究问题。'}</p>}{directory.nextCursor&&<Button disabled={directory.refreshing||directory.loadingMore} loading={directory.loadingMore} onClick={directory.more}>查看更多课题</Button>}</>}
 </section></div></main>;
}
