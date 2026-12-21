import React,{useEffect,useRef,useState} from 'react';
import {Button} from './Components.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import CrfSnapshot from './CrfSnapshot.jsx';
import {createResearchProjectsClient} from '../../src/research-projects-session.js';
import {protocolReviewHref} from '../../src/governance-protocol-route.js';

const statuses={pending:'待审核',published:'已发布',returned:'已退回',stale:'已失效'};
const date=value=>new Date(value).toLocaleString('zh-CN',{hour12:false});
const id=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(value);
const text=value=>typeof value==='string'&&!!value.trim();
const fail=()=>{throw Error('表单审核记录暂时无法核对，请重新读取。');};
const itemPath=item=>'/research-studies/'+item.studyId+'/crf-reviews/'+item.id;
const same=(a,b)=>a.id===b.id&&a.studyId===b.studyId&&a.fingerprint===b.fingerprint;
const actionable=item=>item.status==='pending'&&item.canReview===true;

function checkedItem(item){
 const {form,visits,outcome}=item?.snapshot??{},fields=form?.schema?.fields;
 if(!id(item?.id)||!id(item.studyId)||!text(item.studyTitle)||!text(item.fingerprint)||!/^[a-f0-9]{64}$/.test(item.fingerprint)||
    !Object.hasOwn(statuses,item.status)||!Number.isSafeInteger(item.revisionNo)||item.revisionNo<1||
    typeof item.canReview!=='boolean'||item.status==='returned'&&!text(item.reason)||
    !Number.isFinite(Date.parse(item.submittedAt))||!text(form?.name)||!Array.isArray(fields)||
    !fields.every(f=>id(f?.key)&&text(f.label)&&['number','integer','boolean','text','select'].includes(f.type)&&
     (f.type!=='select'||Array.isArray(f.options)&&f.options.every(o=>text(o)||text(o?.label))))||
    !text(outcome?.label)||!text(outcome.definition)||!text(outcome.unit)||
    !Array.isArray(visits)||!visits.every(v=>id(v?.key)&&text(v.name))||!visits.some(v=>v.key===outcome.visitKey)||
    fields.filter(f=>f.key===outcome.fieldKey).length!==1)fail();
 return item;
}

// Re-read prior pages with current access. Never join claims from an earlier session.
async function readRange(client,tab,pages){
 const rows=[],seen=new Set(),cursors=new Set();
 let cursor=null;
 for(let i=0;i<pages;i++){
  const params=new URLSearchParams({status:tab,...(cursor?{cursor}:{})});
  const result=await client.request('/research-crf-reviews?'+params);
  if(!Array.isArray(result.items))fail();
  for(const row of result.items){
   const item=checkedItem(row);
   if(seen.has(item.id)||(tab==='pending'?!['pending','stale'].includes(item.status):!['published','returned'].includes(item.status)))fail();
   seen.add(item.id);rows.push(item);
  }
  cursor=result.nextCursor;
  if(cursor===null)break;
  if(!text(cursor)||cursors.has(cursor))fail();
  cursors.add(cursor);
 }
 return {rows,more:!!cursor,pages};
}

export default function CrfReviewQueue({tab,revision}){
 const [client]=useState(()=>createResearchProjectsClient());
 const [list,setList]=useState(null),[open,setOpen]=useState(null),[confirm,setConfirm]=useState(null);
 const [reason,setReason]=useState(''),[busy,setBusy]=useState(false),[unknown,setUnknown]=useState(null);
 const [error,setError]=useState(''),[notice,setNotice]=useState('');
 const lock=useRef(null),feedback=useRef(null),heading=useRef(null);
 const pending=tab==='pending';

 useEffect(()=>()=>{lock.current=null;client.invalidate();},[client]);
 useEffect(()=>{if(!confirm&&!unknown)void reload(list?.pages??1);},[revision]);
 useEffect(()=>{
  if(!reason&&!(busy&&confirm)&&!unknown)return;
  const protect=e=>{e.preventDefault();e.returnValue='';};
  window.addEventListener('beforeunload',protect);
  return()=>window.removeEventListener('beforeunload',protect);
 },[reason,busy,confirm,unknown]);
 useEffect(()=>{if(!confirm&&(error||notice))feedback.current?.focus();},[confirm,error,notice]);

 function close(){setConfirm(null);setReason('');setError('');}
 async function run(work){
  if(lock.current)return;
  const token=Symbol();lock.current=token;
  setBusy(true);setNotice('');setError('');
  try{await work(()=>lock.current===token);}
  catch(e){
   if(lock.current!==token)return;
   if([401,403,404].includes(e.status)){
    close();setUnknown(null);setList(null);setOpen(null);
    if(e.status===401)window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));
   }
   setError(e.message);
  }finally{if(lock.current===token){lock.current=null;setBusy(false);}}
 }
 function reload(pages=1){
  return run(async current=>{
   setList(null);
   const next=await readRange(client,tab,pages);
   if(!current())return;
   setList(next);
   if(open&&!next.rows.some(row=>same(open,row)))setOpen(null);
  });
 }
 function accept(original,item){
  const finished=['published','returned'].includes(item.status);
  setList(old=>({...old,rows:old.rows.flatMap(row=>same(row,original)?(finished?[]:[item]):[row])}));
  setOpen(finished?null:item);setUnknown(null);
  if(actionable(item)&&reason){
   setConfirm({item,action:'return'});
   setError('仍待审核，退回原因已保留。请核对后再决定。');
   return;
  }
  close();
  setNotice({finished,message:item.snapshot.form.name+' · '+(item.status==='pending'?'仍待审核，请核对后再决定。':statuses[item.status])});
 }
 function recover(){
  return run(async current=>{
   const data=await client.request(itemPath(unknown));
   const item=checkedItem(data.item);
   if(!same(unknown,item))fail();
   if(current())accept(unknown,item);
  });
 }
 function decide(){
  if(!confirm||unknown||!actionable(confirm.item))return;
  const {item,action}=confirm,isReturn=action==='return';
  if(isReturn&&!reason.trim())return;
  return run(async current=>{
   try{
    const body={action,reason:isReturn?reason.trim():'',fingerprint:item.fingerprint};
    const result=await client.request(itemPath(item)+'/decision',{method:'POST',body});
    if(!current())return;
    const saved=checkedItem(result.item);
    if(!same(item,saved)||saved.status!==(isReturn?'returned':'published'))fail();
    accept(item,saved);
   }catch(e){
    if(!current())return;
    if(e.status!==409&&!e.unknown&&e.status)throw e;
    setConfirm(null);setUnknown(item);
    setError(e.status===409?e.message:'尚未核实“'+item.snapshot.form.name+'”的审核结果，请先核对。');
   }
  });
 }
 const disabled=busy||!!unknown;
 return <section className="gp-card crf-review" aria-label="CRF 审核" aria-busy={busy}>
  <div className="gp-heading">
   <h2 ref={heading} tabIndex={-1}>{pending?'待审核 CRF':'CRF 审核记录'}</h2>
   {!unknown&&<Button disabled={busy} onClick={()=>void reload()}>{error&&!list?'重新读取表单':'刷新表单'}</Button>}
  </div>
  {!confirm&&(notice||error)&&<p role={error?'alert':'status'} tabIndex={-1} ref={feedback}>{error||notice.message}
   {notice?.finished&&pending&&<a href={protocolReviewHref('processed')}> 查看已处理记录</a>}</p>}
  {unknown&&<Button disabled={busy} onClick={()=>void recover()}>核对审核结果</Button>}
  {!list&&!error&&<p role="status">正在读取表单…</p>}
  {list&&!list.rows.length&&!list.more&&<p className="gp-meta">当前没有{pending?'待审核的 CRF。':'CRF 审核记录。'}</p>}
  {!!list?.rows.length&&<ul className="gp-items">{list.rows.map(item=>{
   const expanded=open&&same(open,item),form=item.snapshot.form;
   return <li key={item.id}>
    <div className="gp-heading">
     <div className="gp-item-body">
      <h3>{form.name}</h3>
      <p>{item.studyTitle} · 执行准备第 {item.revisionNo} 版</p>
      <p className="gp-meta">{item.authorName||'提交人信息不可用'} · {date(item.submittedAt)} 提交 · {statuses[item.status]}</p>
      {item.decidedAt&&<p className="gp-meta">{item.reviewerName&&item.reviewerName+' · '}{date(item.decidedAt)} 处理</p>}
      {item.reason&&<p className="gp-reason">退回原因　{item.reason}</p>}
      {item.status==='stale'&&<p>原草稿或来源已变化，请作者核对后重新送审。</p>}
      {item.status==='pending'&&!actionable(item)&&<p>需由有权限的其他审核人办理。</p>}
     </div>
     <Button aria-expanded={!!expanded} disabled={disabled} onClick={()=>setOpen(expanded?null:item)}>
      {expanded?'收起表单':actionable(item)?'核对表单':'查看表单'}
     </Button>
    </div>
    {expanded&&<>
     <CrfSnapshot snapshot={item.snapshot}/>
     {actionable(item)&&<div className="crf-actions">
      <Button disabled={disabled} onClick={e=>setConfirm({item,action:'return',trigger:e?.currentTarget})}>退回修改</Button>
      <Button primary disabled={disabled} onClick={e=>setConfirm({item,action:'publish',trigger:e?.currentTarget})}>批准并发布</Button>
     </div>}
    </>}
   </li>;
  })}</ul>}
  {list?.more&&<Button disabled={disabled} onClick={()=>void reload(list.pages+1)}>查看更多表单</Button>}
  {confirm&&<ConfirmDialog title={confirm.action==='return'?'退回这份 CRF？':'批准并发布这份 CRF？'}
   confirmLabel={confirm.action==='return'?'确认退回':'确认发布'} danger={false} busy={busy}
   confirmDisabled={confirm.action==='return'&&!reason.trim()} onCancel={close} onConfirm={()=>void decide()}
   returnFocus={confirm.trigger} fallbackFocus={heading.current}>
   <p>{confirm.item.studyTitle} · {confirm.item.snapshot.form.name} · 执行准备第 {confirm.item.revisionNo} 版</p>
   {confirm.action==='return'?<label>退回原因<textarea className="crf-reason" rows={4} value={reason} maxLength={500} required onChange={e=>setReason(e.target.value)}/></label>:
    <p>将在本研究发布固定表单和主要结局“{confirm.item.snapshot.outcome.label}”。研究方案仍需单独审核和启用。</p>}
   {error&&<p role="alert">{error}</p>}
  </ConfirmDialog>}
 </section>;
}
