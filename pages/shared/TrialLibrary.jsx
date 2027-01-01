import React,{useEffect,useRef,useState} from 'react';
import {Button} from './Components.jsx';
import {evidenceOutput} from './trial-evidence-output.mjs';

const modes={compare:'文献比较',review:'生成综述草稿',plan:'生成方案草稿'};
export function useTrialLibrary(client,path,version,sources){
 const [state,set]=useState({records:[]});
 const ticket=useRef(0);
 const writing=useRef(false);
 const {records}=state;
 async function refresh(mode,record,revision){
  if(writing.current)return;
  const id=++ticket.current;
  writing.current=!!record;
  set(old=>({...old,error:'',output:'',busy:true}));
  try{
   const result=await client.post(path,record?{library:'save',record,...revision&&{revision}}:{library:'read'});
   if(id!==ticket.current)return;
   if(result.version!==version||!result.records.every(r=>sources.some(p=>p.url.replace(/\/$/,'').endsWith('/'+r.pmid))))throw Error();
   const changed=mode&&JSON.stringify(result.records.map(r=>r.revision).sort())!==JSON.stringify(records.map(r=>r.revision).sort());
   const output=mode&&!changed&&result.records.length?evidenceOutput(mode,result.records):'';
   set({...result,output,error:changed?'个人证据有变化，请核对后重新生成。':''});
   return true;
  }catch(e){
   if(id!==ticket.current)return;
   const denied=[401,403].includes(e.status);
   set({records:[],denied,error:denied?'当前没有个人资料访问权限。':e.status===409?'证据版本已变化，请重新核对个人库。':e.status===422?'请核对笔记中的敏感信息。':record?'未确认保存结果，请先重新核对个人库。':'暂时无法读取个人证据。'});
   return false;
  }finally{writing.current=false;}
 }
 useEffect(()=>{
  refresh();
  function visible(){if(!document.hidden)refresh();}
  document.addEventListener('visibilitychange',visible);
  return ()=>{++ticket.current;document.removeEventListener('visibilitychange',visible);};
 },[path]);
 return {...state,refresh,save:(record,revision)=>refresh(null,record,revision)};
}

export function TrialLibrary({library,renderEditor}){
 const {records,error,busy,output,invalid,refresh,denied}=library;
 if(denied||!records.length&&!error&&!invalid?.length)return null;
 return <div className="trial-pdf" aria-label="个人全文证据">
  <strong>个人全文证据 · {records.length} 项结果</strong>
  {error&&<p role="alert">{error}</p>}
  {invalid?.length>0&&<p>PMID {invalid.join('、')} 的文档或原件已变化，相关记录未带入。请到个人知识库核对版本。</p>}
  {records.map(r=><details key={r.revision} data-saved-paper={r.pmid}>
   <summary>{r.target.outcome} · {r.target.time} · {r.target.comparison} · 初评{r.overall} · PMID {r.pmid}</summary>
   <p>{r.title} · {r.kbName} · {r.linked?'已关联库内原件':'原件保留在本机，仅关联指纹'}</p>
   <p>{r.target.design} · {r.target.effect} · {r.target.result}</p>
   {r.fields.map(f=><div key={f.key}>{f.label}　{f.note||'未摘记'} {f.location}</div>)}
   {r.domains.map(d=><p key={d.key}><strong>{d.label} · {d.review.grade}</strong>　{d.review.reason||'待补依据'} {d.review.basis||d.location}</p>)}
   {r.combined&&<p>{r.combined}</p>}
   {renderEditor&&<details><summary>补充摘记与初评</summary>{renderEditor(r)}</details>}
  </details>)}
  <div className="review-actions">
   {!!records.length&&Object.entries(modes).map(([mode,label])=><Button key={mode} disabled={busy} onClick={()=>refresh(mode)}>{label}</Button>)}
   <Button disabled={busy} onClick={()=>refresh()}>重新核对个人库</Button>
  </div>
  {!!records.length&&<small>按本次文献中已保存的个人结果整理，不调用模型。正式方案仍需核对已审核依据。</small>}
  {output&&<div data-evidence-output="" tabIndex={0}>
   <p>{output}</p><Button onClick={()=>{
    const url=URL.createObjectURL(new Blob([output],{type:'text/plain;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='个人证据工作稿.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
   }}>下载工作稿</Button>
  </div>}
 </div>;
}
