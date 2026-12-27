import React,{useRef,useState} from 'react';
import {Button} from './Components.jsx';
import Markdown from '../../src/knowledge-reuse/components/Markdown.tsx';
import {reportManuscript,citation,manuscriptLines,manuscriptDifferences} from '../../src/report-manuscript.js';

function Paragraphs({parts}){
 return parts.map(part=><div key={part.startLine}>
  <p>{part.text}</p>
  <details><summary>核对依据 {citation(part)}</summary>
   <Markdown allowImages={false} headingOffset={2}>{part.quote}</Markdown>
  </details>
 </div>);
}

function Compare({draft}){
 const [edited,setEdited]=useState(null);
 const original=manuscriptLines(draft).join('\n');
 if(edited===null)return <Button onClick={()=>setEdited(original)}>比对修订稿</Button>;
 const changes=manuscriptDifferences(draft,edited);
 return <>
  <label className="wf-field">待核对的修订稿
   <textarea rows={8} value={edited} maxLength={1000000} onChange={e=>setEdited(e.target.value)}/>
  </label>
  <p>可直接修改或粘贴同版修订稿，按原分段逐行比对。内容仅供核对，关闭草稿或刷新后清除。</p>
  <p role="status">{changes.length?'与固定稿有 '+changes.length+' 行差异，请逐项核对。':'文字、数值和引用与固定稿一致。'}</p>
  {changes.length>0&&<ol className="fr-history">{changes.slice(0,100).map(c=><li key={c.line}>
   <strong>第 {c.line} 行</strong>
   <p>固定稿　{c.original??'（无此行）'}</p>
   <p>修订稿　{c.edited??'（已删除）'}</p>
  </li>)}</ol>}
  {changes.length>100&&<p>仅展示前 100 处差异。请分段核对后再继续。</p>}
 </>;
}

export default function ReportManuscript({report,studyId,session}){
 const [draft,setDraft]=useState(null),[phase,setPhase]=useState('idle');
 const epoch=useRef(0);
 async function check(){
  const token=++epoch.current;
  setPhase('checking');
  try{
   if(!await session.load())throw Error();
   const value=await reportManuscript(report,{studyId,artifactId:report.artifactId});
   if(token!==epoch.current)return;
   setDraft(value);
   setPhase(value?'ready':'unavailable');
  }catch{if(token===epoch.current)setPhase('retry');}
 }
 function toggle(e){
  if(e.currentTarget!==e.target)return;
  if(e.currentTarget.open)void check();
  else{epoch.current++;setDraft(null);setPhase('idle');}
 }
 return <details className="fr-section" onToggle={toggle}>
  <summary>论文方法与结果草稿</summary>
  {phase==='checking'&&<p role="status">正在核对固定报告和分析来源…</p>}
  {phase==='retry'&&<p role="alert">尚未核实当前报告。<Button disabled={session.busy} onClick={check}>重新核对</Button></p>}
  {phase==='unavailable'&&<p role="alert">此版本的统计表与分析来源暂无法逐项对应。请核对报告正文与附录。</p>}
  {draft&&<>
   <p>依据已审核的第 {draft.version} 版报告整理，仅引用本版原文。草稿需人工复核，合成结果不能用于临床推断。</p>
   <div className="fr-markdown">
    <h3>方法</h3><Paragraphs parts={draft.methods}/>
    <h3>结果</h3><Paragraphs parts={draft.results}/>
   </div>
   <Compare draft={draft}/>
  </>}
 </details>;
}
