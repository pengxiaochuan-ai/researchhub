import React,{useEffect,useState} from 'react';

function label({status,progress,literature}){
 if(status==='processing'&&literature?.items?.length)return '文献已找到，正在生成 AI 解读';
 if(status==='queued')return '已排队，等待处理';
 if(progress?.stage==='searching')return '正在检索公开文献';
 if(progress?.stage==='reviewing'){
  const {records,abstracts}=progress;
  return '正在整理证据 · '+records+' 篇候选文献，'+abstracts+' 篇有可用摘要';
 }
 return '正在处理问题';
}

export function AgentProgress({job}){
 const [start]=useState(()=>Date.parse(job.createdAt)||Date.now());
 const [now,setNow]=useState(Date.now);
 useEffect(()=>{
  const timer=setInterval(()=>setNow(Date.now()),1000);
  return ()=>clearInterval(timer);
 },[]);
 const seconds=Math.max(0,Math.floor((now-start)/1000));
 const elapsed=seconds<60?seconds+' 秒':Math.floor(seconds/60)+' 分 '+seconds%60+' 秒';
 return <div className="agent-progress">
  <div className="agent-progress-line">
   <span role="status">{label(job)}</span>
   <span aria-hidden="true">{elapsed}</span>
  </div>
  {seconds>=8&&<div>{seconds>=25?'可以切换对话，稍后从历史会话查看，无需重复发送。':'回答会自动显示，等待时可继续输入。'}</div>}
 </div>;
}
