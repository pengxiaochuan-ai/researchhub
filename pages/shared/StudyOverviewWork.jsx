import React from 'react';
import {formalTasksUrl,safeFormalTaskHref} from '../../src/formal-tasks-session.js';

const completedReminder='访视已完成，核对待办';
const taskLabels=new Map([['open','待处理'],['in_progress','进行中'],['blocked','受阻']]);
const deadline=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'numeric',day:'numeric'});
const taskTitle=task=>task.title==='data_capture'?'数据采集':task.title;

const clock=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const due=t=>t.dueAt&&(Number.isFinite(Date.parse(t.dueAt))?'截止 '+deadline.format(new Date(t.dueAt)):'截止时间待核对');

function taskLink(task,studyId,index,grouped){
 const source=task.context;
 const known=source?.status==='current'&&['formal_visit','formal_response_ref'].includes(source.kind)
  &&source.context?.kind===source.kind;
 const completed=known&&source.visitStatus==='completed';
 const capture=known&&!completed&&source.canCapture===true&&task.status!=='blocked'
  &&safeFormalTaskHref(source.navigation?.href,studyId,source);
 const target=known&&[source.subjectCode,source.visitName,source.formTitle].filter(Boolean).join(' · ');
 const label=target||(grouped?'待办 '+(index+1):taskTitle(task));
 const state=task.status==='blocked'?'受阻':completed?completedReminder:
  source?.status==='changed'?'来源已变化':source?.status==='restricted'?'来源待核对':
  capture?'进入采集':!target&&taskTitle(task)==='数据采集'?'核对关联对象':taskLabels.get(task.status);
 return {label,state,href:capture||formalTasksUrl({studyId},task.id)};
}

export default function StudyOverviewWork({tasks,studyId,action}){
 const invalid=!Array.isArray(tasks)||tasks.length>3||tasks.some(task=>!/^[A-Za-z0-9_-]{1,160}$/.test(task?.id??'')||!taskLabels.has(task.status)||typeof task.title!=='string'||!task.title);
 const same=!invalid&&tasks.length>1&&tasks.every(t=>taskTitle(t)===taskTitle(tasks[0])&&due(t)===due(tasks[0]));
 const rows=invalid?[]:tasks.map((task,index)=>taskLink(task,studyId,index,same));
 const sharedReminder=same&&rows.every(row=>row.state===completedReminder);
 const reminderId=React.useId();
 const showTime=same&&tasks.some(t=>t.dueAt!==tasks[0].dueAt)&&tasks.every(t=>Number.isFinite(Date.parse(t.dueAt)));
 return <section className="rs-panel rs-my-work" aria-label="我的待办">
  <div className="rs-heading"><h2>我的待办</h2>{action}</div>
  {invalid?<p role="alert">待办信息不完整，请重新读取概览。</p>:!tasks.length?<p>暂无本人待办</p>:<>
   {same&&<div className="rs-work-group">
    <strong>{taskTitle(tasks[0])} · {tasks.length} 项</strong>
    {sharedReminder&&<span className="rs-task-state" id={reminderId}>{completedReminder}</span>}
    {tasks[0].dueAt&&<span>{due(tasks[0])}</span>}
   </div>}
   <ul>{tasks.map((task,index)=>{
    const {href,label,state}=rows[index];
    return <li key={task.id}>
     <a href={href} aria-describedby={sharedReminder?reminderId:undefined}>{!same&&label!==taskTitle(task)&&taskTitle(task)+' · '}{label}</a>
     {!sharedReminder&&<span className="rs-task-state" data-status={task.status}>{state}</span>}
     {showTime&&<time dateTime={task.dueAt}>{clock.format(new Date(task.dueAt))}</time>}
     {!same&&due(task)&&<span>{due(task)}</span>}
    </li>;
   })}</ul>
  </>}
 </section>;
}
