import React,{useEffect,useRef,useState} from 'react';
import {Button} from './Components.jsx';

const states={waiting:'跟踪中',checking:'正在检索',stopped:'已退订',restricted:'因权限或来源变化已停止',expired:'本轮已结束',limit:'已达跟踪容量，本轮已结束'};
const showTime=t=>new Date(t).toLocaleString('zh-CN');
const active=r=>['waiting','checking'].includes(r?.state);

export function LiteratureMonitor({path,client,disabled}){
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[view,setView]=useState(null),[error,setError]=useState('');
 const epoch=useRef(0),posting=useRef(false);
 async function reload(){
  if(posting.current)return;
  const n=++epoch.current;
  setBusy(true);setError('');
  try{
   const state=await client.get(path);
   if(n===epoch.current)setView(state);
  }catch(e){
   if(n!==epoch.current)return;
   setView(null);setError(e.code==='MONITOR_SKILL'?'当前账号没有文献跟踪权限。':'暂时无法核对订阅，请检查课题权限和来源。');
  }finally{if(n===epoch.current)setBusy(false);}
 }
 useEffect(()=>{
  if(!open)return;
  const refresh=()=>{if(document.hidden){epoch.current++;setView(null);}else void reload();};
  refresh();document.addEventListener('visibilitychange',refresh);
  return ()=>{epoch.current++;document.removeEventListener('visibilitychange',refresh);};
 },[path,client,open]);
 const r=view?.record;
 useEffect(()=>{
  if(!open||!active(r)||error||busy)return;
  const t=setTimeout(()=>{if(!document.hidden)void reload();},r.state==='checking'||!view.last?11000:60000);
  return ()=>clearTimeout(t);
 },[r,open,busy,error]);
 async function change(action){
  if(posting.current||busy)return;
  const n=++epoch.current;posting.current=true;setBusy(true);setError('');
  const body={action,revision:r?.revision??null};
  if(action==='subscribe')body.consent=view.consent;
  let failed=false;
  try{await client.post(path,body);}catch{failed=true;}
  finally{posting.current=false;}
  if(epoch.current!==n){
   if(!document.hidden)void reload();
   return;
  }
  await reload();
  if(failed&&epoch.current===n+1)setError('未收到操作确认。请核对当前状态，系统不会重复提交。');
 }
 const last=view?.last;
 return <details className="review-discovery" onToggle={event=>{if(event.target===event.currentTarget){
  setOpen(event.currentTarget.open);if(!event.currentTarget.open)setView(null);
 }}}>
  <summary>跟踪本主题的新文献</summary>
  {busy&&!view&&<p role="status">正在核对订阅…</p>}
  {error&&<p role="alert">{error} <Button disabled={busy} onClick={reload}>核对状态</Button></p>}
  {view&&<>
   {r&&<p role="status">{states[r.state]}{active(r)&&' · 截至 '+showTime(r.until)}{r.state==='waiting'&&r.next&&' · 下次 '+showTime(r.next)}</p>}
   {view.restricted?<p>当前无法核对材料或权限，仍可退订。</p>:<>
    <p>{view.preview.topic} · 订阅后在后台首次查询，随后每天一次，共七天。只在此回答提示相对原清单新检出的文献，无邮件通知。</p>
    <p>仅跟踪 Europe PMC 和 PubMed 各自返回的前十条，可能遗漏其他记录。新检出不代表近期发表。</p>
    <details><summary>核对订阅检索式</summary>{view.preview.queries.map(q=><p key={q.index}>{q.index} · {q.query}</p>)}</details>
    {last&&<details><summary>最近核对 {showTime(last.at)} · {last.status==='complete'?'新检出 '+last.added+' 条':'检索未完成，未更新去重记录'}</summary>
     {last.receipts.map(row=><p key={row.index}>{row.sourceName} · {row.status==='failed'?'查询失败':'读取 '+row.returned+' 条，命中 '+(row.total??'未核实')}</p>)}
    </details>}
    {view.updates?.slice().reverse().map(batch=><details key={batch.at}>
     <summary>{showTime(batch.at)} · 新检出 {batch.added.length} 条</summary>
     <ul>{batch.added.map(p=><li key={p.url}><a target="_blank" rel="noopener noreferrer" href={p.url}>{p.title}</a> {p.date}</li>)}</ul>
    </details>)}
   </>}
   {active(r)?<Button disabled={busy} onClick={()=>change('stop')}>退订</Button>:
    <Button disabled={busy||disabled} onClick={()=>change('subscribe')}>同意按以上条件订阅七天</Button>}
  </>}
 </details>;
}
