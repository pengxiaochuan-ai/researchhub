import React from 'react';
import {hubAiHref} from '../../src/article-ai-session.js';
import {makeDesignWorkspaceUrl} from '../../src/research-design-session.js';
import {makeCrfMethodAssetUrl} from '../../src/crf-method-assets-session.js';
import {formalTasksUrl} from '../../src/formal-tasks-session.js';
import OpportunityOrigin from './OpportunityOrigin.jsx';
import './real-study-overview.css';
import './research-projects.css';

const metrics=[['subjects','受试者'],['centers','研究中心'],['members','研究成员'],['tasks','研究任务'],['protocols','研究方案']];
const validCount=n=>Number.isSafeInteger(n)&&n>=0;
const taskLabels=new Map([['open','待处理'],['in_progress','进行中'],['blocked','受阻']]);
const deadline=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'numeric',day:'numeric'});

function StudyTodos({tasks,studyId}){
 if(!Array.isArray(tasks)||!tasks.length)return null;
 const invalid=tasks.length>3||tasks.some(task=>!/^[A-Za-z0-9_-]{1,160}$/.test(task?.id??'')||!taskLabels.has(task.status)||typeof task.title!=='string'||!task.title);
 if(invalid)return <p role="alert">待办信息不完整，请重新读取概览。</p>;
 return <section className="rs-todos" aria-label="我的待办">
  <h2>我的待办</h2>
  <ul>{tasks.map(task=><li key={task.id}>
   <span className="rs-task-state" data-status={task.status}>{taskLabels.get(task.status)}</span>
   {studyId?<a href={formalTasksUrl({studyId},task.id)}>{task.title}</a>:<strong>{task.title}</strong>}
   {task.dueAt&&<span>{Number.isFinite(Date.parse(task.dueAt))?'截止 '+deadline.format(new Date(task.dueAt)):'截止时间待核对'}</span>}
  </li>)}</ul>
 </section>;
}

export default function StudyOverviewLayout({
 project,groupName,status,summaryAction,counts={},designScope,memberScope,subjectActions,taskAction,
 centers,dueVisits,children,studyId,myTasks,workflow,preparing=false
}){
 const actions={
  subjects:subjectActions,
  members:memberScope&&<a href={'/pages/s11/?'+new URLSearchParams({members:'1',...memberScope})}>成员与权限</a>,
  tasks:taskAction,
  protocols:designScope&&<a href={makeDesignWorkspaceUrl('q02',designScope)}>研究方案草稿</a>
 };
 const facts=[
  ['研究类型',project?.researchType],['研究人群',project?.pico?.p],['干预措施',project?.pico?.i],
  ['对照组',project?.pico?.c],['研究结局',project?.pico?.o]
 ].filter(([,value])=>typeof value==='string'&&value.trim());
 const description=project?.question||project?.description;
 const visible=metrics.filter(([key])=>validCount(counts[key])||actions[key]);
 if(!project)return null;
 return <div className="rs-focus">
  <section className="rs-panel rs-progress" aria-label="研究进度">
   <div className="rh-study-summary">
    <strong>{project.title}</strong><span className="rs-badge">{status}</span>{summaryAction}
   </div>
   {groupName&&<p className="rs-group">研究组 · {groupName}</p>}
   <div className="rs-step">{children}</div>
   <StudyTodos tasks={myTasks} studyId={studyId}/>
   {workflow}
  </section>
  {visible.length>0&&<div className="metrics-row">{visible.map(([key,label])=>
   <section className="metric-card" key={key}>
    <span className="metric-title">{label}</span>
    {validCount(counts[key])&&<span className="metric-value">{counts[key]}</span>}
    {key==='tasks'&&Array.isArray(myTasks)&&!myTasks.length&&<small className="rs-clear">无本人待办</small>}
    {actions[key]&&<div className="metric-actions">{actions[key]}</div>}
   </section>)}</div>}
  <div className="rs-columns">
   <div className="rs-work">
    {dueVisits}
    {centers&&<details className="rs-panel rs-centers" open={preparing}>
     <summary>研究中心与入组目标</summary>{centers}
    </details>}
   </div>
   <aside className="rs-panel rs-reference">
    {(description||facts.length>0||project.opportunityOrigin)&&<section>
     <h2>研究信息</h2>
     {description&&<p>{description}</p>}
     {facts.length>0&&<dl>{facts.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
     <OpportunityOrigin origin={project.opportunityOrigin}/>
    </section>}
    <div className="rs-actions">
     {designScope&&<a href={makeCrfMethodAssetUrl('a01',designScope)}>本人方法资产</a>}
     {designScope&&<a href={hubAiHref(undefined,undefined,designScope)}>与 AI 进一步讨论</a>}
    </div>
   </aside>
  </div>
 </div>;
}
