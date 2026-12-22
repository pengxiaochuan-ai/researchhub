import React,{useState,useRef} from 'react';
import {studySummary} from '../../src/agent-study-conditions.js';

export function StudyConditions({value,preview=false,researchTopic}){
 const summary=studySummary(value,researchTopic);
 if(summary.error)return <p role="status">{summary.error}</p>;
 const {topic,equipment,protocol,forms,plan,simulation,samples,next}=summary;
 return <section className="research-review study-conditions" aria-label="本课题研究条件">
  <strong>{simulation?'合成演练 · 仅供模拟':'本课题当前条件'}</strong>
  {!preview&&<p>{topic}{summary.candidate}</p>}
  <dl>
   <dt>脑电设备</dt><dd>{equipment}</dd>
   <dt>样本</dt><dd>{samples}</dd>
   <dt>量表与表单</dt><dd>{protocol}。{forms}</dd>
  </dl>
  {!!plan.length&&<details><summary>查看 {plan.length} 次访视的采集要求</summary>
   {plan.map((text,i)=><p key={i}>{text}</p>)}
  </details>}
  <p>{next}</p>
  <small>按本课题共享库的设备登记、参与记录和方案核对 · {new Date(value.checkedAt).toLocaleString('zh-CN')}</small>
 </section>;
}

export function StudyLookup({sessionId,client}){
 const [value,setValue]=useState(null),generation=useRef(0);
 async function check(){
  const epoch=++generation.current;
  setValue('loading');
  try{
   const data=await client.get('/sessions/'+encodeURIComponent(sessionId)+'/study-conditions');
   if(generation.current===epoch)setValue(data);
  }catch(e){if(generation.current===epoch)setValue({error:[403,404].includes(e.status)?'restricted':'unavailable'});}
 }
 return <details className="research-review study-lookup" onToggle={ev=>{
  if(ev.target!==ev.currentTarget)return;
  if(ev.currentTarget.open)void check();
  else{generation.current++;setValue(null);}
 }}>
  <summary>核对课题条件</summary>
  {value==='loading'?<p role="status">正在核对课题条件…</p>:value&&<StudyConditions value={value} preview/>}
 </details>;
}
