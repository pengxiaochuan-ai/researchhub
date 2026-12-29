import React,{useEffect,useState} from 'react';
import {createPortal} from 'react-dom';
import {hubAiHref} from '../../src/article-ai-session.js';
import {makeDesignWorkspaceUrl} from '../../src/research-design-session.js';
import {makeCrfMethodAssetUrl} from '../../src/crf-method-assets-session.js';
import StudyOverviewWork from './StudyOverviewWork.jsx';
import {formalUrl} from '../../src/formal-preparation-session.js';
import OpportunityOrigin from './OpportunityOrigin.jsx';
import './real-study-overview.css';
import './research-projects.css';

const metrics=[['subjects','受试者'],['centers','研究中心'],['members','研究成员'],['tasks','研究任务'],['protocols','研究方案']];
const validCount=n=>Number.isSafeInteger(n)&&n>=0;
const taskLabels=new Map([['open','待处理'],['in_progress','进行中'],['blocked','受阻']]);
const deadline=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'numeric',day:'numeric'});

function StudyTodos({tasks}){
 if(!Array.isArray(tasks)||!tasks.length)return null;
 const invalid=tasks.length>3||tasks.some(task=>!/^[A-Za-z0-9_-]{1,160}$/.test(task?.id??'')||!taskLabels.has(task.status)||typeof task.title!=='string'||!task.title);
 if(invalid)return <p role="alert">待办信息不完整，请重新读取概览。</p>;
 return <section className="rs-todos" aria-label="我的待办">
  <h2>我的待办</h2>
  <ul>{tasks.map(task=><li key={task.id}>
   <span className="rs-task-state" data-status={task.status}>{taskLabels.get(task.status)}</span>
   <strong>{task.title}</strong>
   {task.dueAt&&<span>{Number.isFinite(Date.parse(task.dueAt))?'截止 '+deadline.format(new Date(task.dueAt)):'截止时间待核对'}</span>}
  </li>)}</ul>
 </section>;
}

// The shell owns the title card. Move only the verified study context into
// its empty description line, keeping an inline fallback for standalone use.
function StudyContext({title,status}){
 const findSlot=()=>globalThis.document?.querySelector('[data-page-context="s01"] .qiyan-page-heading-copy > p:empty');
 const [slot,setSlot]=useState(findSlot);
 useEffect(()=>{
  if(slot)return;
  const locate=()=>{
   const target=findSlot();
   if(target)setSlot(target);
   return target;
  };
  if(locate())return;
  const observer=new MutationObserver(()=>{if(locate())observer.disconnect();});
  observer.observe(document.body,{childList:true,subtree:true});
  return ()=>observer.disconnect();
 },[slot]);
 const context=<span className={slot?'rh-study-summary rs-context-summary':'rh-study-summary'}>
  <strong>{title}</strong><span className="rs-badge">{status}</span>
 </span>;
 return slot?createPortal(context,slot):context;
}

export default function StudyOverviewLayout({
 project,groupName,status,summaryAction,counts={},designScope,memberScope,subjectActions,taskAction,
 centers,onOpenCenters,dueVisits,outputs,children,studyId,myTasks,workflow,preparing=false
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
 if(studyId)return <div className="rs-focus rs-workbench">
  <section className="rs-panel rs-progress" aria-label="研究进度">
   <StudyContext title={project.title} status={status}/>
   <div className="rs-step">{children}</div>
   {workflow}
  </section>
  {(taskAction||dueVisits)&&<div className="rs-current">
   {taskAction&&<StudyOverviewWork tasks={myTasks} studyId={studyId} action={taskAction}/>}
   {dueVisits}
  </div>}
  {outputs}
  <section className="rs-panel rs-tools" aria-label="研究管理">
   <nav className="rs-actions" aria-label="常用入口">
    {subjectActions&&<span>{subjectActions}{validCount(counts.subjects)&&<small>已建档 {counts.subjects} 人</small>}</span>}
    <span><a href={formalUrl('s02',studyId)}>正式方案</a>{validCount(counts.protocols)&&<small>{counts.protocols} 个版本</small>}</span>
   </nav>
   <details className="rs-reference">
    <summary>研究信息{designScope?'与个人草稿':''}</summary>
    <div className="rs-actions">
     {summaryAction}
     {designScope&&<a href={hubAiHref(undefined,undefined,designScope)}>与岐研 AI 讨论</a>}
     {designScope&&<a href={makeDesignWorkspaceUrl('q02',designScope)}>个人研究设计草稿</a>}
     {designScope&&<a href={makeCrfMethodAssetUrl('a01',designScope)}>本人方法资产</a>}
    </div>
    {groupName&&<p className="rs-group">研究组 · {groupName}</p>}
    {description&&<p>{description}</p>}
    {facts.length>0&&<dl>{facts.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
    <OpportunityOrigin origin={project.opportunityOrigin}/>
   </details>
   {centers&&<details className="rs-centers" onToggle={e=>{if(e.currentTarget.open)onOpenCenters?.();}}>
    <summary>研究中心与入组目标{counts.centers>0?' · '+counts.centers+' 个中心':''}</summary>{centers}
   </details>}
   {actions.members&&<details className="rs-team">
    <summary>团队配置</summary>
    <div className="rs-actions"><span>{actions.members}{validCount(counts.members)&&<small>{counts.members} 人</small>}</span></div>
   </details>}
  </section>
 </div>;
 return <div className="rs-focus">
  <section className="rs-panel rs-progress" aria-label="研究进度">
   <div className="rh-study-summary">
    <strong>{project.title}</strong><span className="rs-badge">{status}</span>{summaryAction}
   </div>
   {groupName&&<p className="rs-group">研究组 · {groupName}</p>}
   <div className="rs-step">{children}</div>
   <StudyTodos tasks={myTasks}/>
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
