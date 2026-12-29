import React,{useState} from 'react';
import {Button} from './Components.jsx';

const publicIndex=/^https:\/\/(?:europepmc\.org\/article\/[A-Z]{2,6}\/[\w-]+|pubmed\.ncbi\.nlm\.nih\.gov\/[1-9]\d*\/|clinicaltrials\.gov\/study\/NCT\d{8})$/;

export default function ReviewPapers({job,answer}){
 const completed=job.status==='completed';
 const batch=completed?answer?.meta?.sourceStatus==='snapshot'&&answer.meta.literature:
  ['processing','failed'].includes(job.status)&&job.literature;
 const [reading,setReading]=useState(false);
 const [expanded,setExpanded]=useState(null);
 const open=expanded??!completed;
 const onAbstractToggle=event=>{
  const anyOpen=!!event.currentTarget.closest('ol')?.querySelector('details[open]');
  if(anyOpen)setExpanded(true);
  setReading(anyOpen);
 };
 const items=batch?.items;
 if(!Array.isArray(items)||!items.length||!items.every(i=>publicIndex.test(i?.url)))return null;
 const jump=event=>{
  const target=event.currentTarget.closest('.agent-message')?.nextElementSibling;
  if(!target?.classList.contains('hub-agent-answer'))return;
  target.focus({preventScroll:true});
  target.scrollIntoView({block:'start'});
 };
 return <>
 {completed&&open&&reading&&<Button onClick={jump}>查看 AI 解读</Button>}
 <details className="review-papers" open={open} onToggle={event=>{
  if(event.target===event.currentTarget&&event.currentTarget.open!==open)setExpanded(event.currentTarget.open);
 }}>
  <summary>检索结果（{items.length} 条）{batch.partial?' · 部分检索未完成':''}</summary>
  <ol>{items.map(i=><li key={i.id}>
   <a href={i.url} target="_blank" rel="noopener noreferrer">{i.title}</a>
   <div className="paper-meta">
    <span>{i.source}{i.comparison?' · 方法对照':''}</span>
    {i.abstract?<details onToggle={onAbstractToggle}>
     <summary>原文摘要{i.truncated?'（节选）':''}</summary>
     <p>{i.abstract}</p>
    </details>:<span>{i.registry?'试验注册记录':'未提供摘要'}</span>}
   </div>
  </li>)}</ol>
 </details>
 </>;
}
