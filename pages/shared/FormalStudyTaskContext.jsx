import React,{useEffect,useState} from 'react';
import {Button} from './Components.jsx';
import FormalTaskSourcePicker,{useFormalTaskMode} from './FormalTaskSourcePicker.jsx';
import {safeFormalTaskHref} from '../../src/formal-tasks-session.js';

function SourceSummary({task,studyId}){
 const source=task.context;
 if(!source||source.kind==='none')return <p>尚未关联受试者或访视。</p>;
 if(!['current','changed'].includes(source.status))return <p>关联来源当前受限，旧摘要不再显示。</p>;
 const href=safeFormalTaskHref(source.navigation?.href,studyId,source);
 const response=source.kind==='formal_response_ref';
 const label=response?'固定答卷第'+source.context?.sourceVersion+'次修订':source.origin==='enrollment'?'入组时关联':'关联访视';
 const pending=['open','in_progress','blocked'].includes(task.status);
 return <>
  <p><strong>{[source.subjectCode,source.visitName||source.label,source.formTitle].filter(Boolean).join(' · ')}</strong> · {label}</p>
  {source.status==='changed'?<p>来源已变化，请重新核对。</p>:source.visitStatus==='completed'&&<p>{pending?'访视已完成，任务待核对。':'访视已完成。'}</p>}
  {href&&<a href={href}>{response?'核对固定答卷':source.visitStatus==='completed'?'核对关联访视':'打开关联访视'}</a>}
 </>;
}

export default function FormalStudyTaskContext({task,busy,unknown,onSave,onDirty}){
 const mode=useFormalTaskMode(),[picked,setPicked]=useState(null),[sourceBusy,setSourceBusy]=useState(false),source=task.context;
 useEffect(()=>{onDirty(Boolean(picked));return()=>onDirty(false);},[picked,onDirty]);
 const linked=source&&source.kind!=='none';
 return <section className="s08-context">
  <h4>受试者与访视</h4>
  <SourceSummary task={task} studyId={mode.studyId}/>
  <p>任务完成或验收不会自动完成访视或批准答卷。</p>
  {task.capabilities.canLink&&<>
   <details><summary>{linked?'调整关联':'关联受试者与访视'}</summary>
    <FormalTaskSourcePicker onBusy={setSourceBusy} disabled={busy||unknown} onSelect={setPicked}/>
    {linked&&<Button disabled={busy||unknown} onClick={()=>setPicked({kind:'none'})}>解除当前关联</Button>}
   </details>
   {picked&&<div className="wf-toolbar">
    <p>{picked.kind==='none'?'将解除当前关联，来源与历史保留。':'已选择'+(picked.kind==='formal_response_ref'?'固定答卷修订':'访视')+'。'}</p>
    <Button primary disabled={busy||unknown||sourceBusy} onClick={()=>onSave(picked,task)}>确认关联</Button>
    <Button disabled={busy||unknown} onClick={()=>setPicked(null)}>取消关联修改</Button>
   </div>}
  </>}
 </section>;
}
