import React,{useEffect,useRef,useState} from 'react';
import {Button,Card} from './Components.jsx';
import {subjectUrl} from '../../src/research-subjects-session.js';
import {formatDueVisitDate} from '../../src/study-due-visits-session.js';
import {getPlatformUser} from '../../src/platform-user.js';
const severity={mild:'轻度',moderate:'中度',severe:'重度'};
const result={tracking:'跟踪中',recovered:'已恢复',residual:'有后遗症',other:'其他转归'};
const day=x=>formatDueVisitDate(x);
export default function SubjectSafety({client,identity,studyId,subject,enrollment,onDirty}){
 const [page,setPage]=useState(null),[editing,setEditing]=useState(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState(''),[retry,setRetry]=useState(null);
 const epoch=useRef(0),inFlight=useRef(false);
 const path='/research-studies/'+encodeURIComponent(studyId)+'/subject-safety';
 const current=t=>{const u=getPlatformUser();return epoch.current===t&&u.authenticated&&identity===u.id+':'+u.authVersion;};
 const active=enrollment?.enrolledAt&&['enrolled','grouped','in_progress'].includes(enrollment.status);
 async function load(before){
  if(inFlight.current)return;
  const t=++epoch.current;setBusy(true);setError('');
  try{
   const q=new URLSearchParams({...(subject?{subjectId:subject.id}:{}),...(before?{before}:{})});
   const r=await client.request(path+'?'+q);
   if(!current(t))return;
   if(r.studyId!==studyId||!Array.isArray(r.items)||r.items.some(x=>!x.id||!x.subjectId||subject&&x.subjectId!==subject.id))throw Error('记录与当前研究不匹配。');
   setPage({...r,items:before?[...page.items,...r.items]:r.items});
   if(!r.canRecord){setEditing(null);setRetry(null);}
  }catch(e){if(current(t)){setError(e.message);if([401,403,404].includes(e.status)){setPage(null);setEditing(null);setRetry(null);}}}
  finally{if(current(t))setBusy(false);}
 }
 useEffect(()=>{
  void load();
  const focus=()=>{if(document.visibilityState==='visible')void load();};
  window.addEventListener('focus',focus);
  return()=>{++epoch.current;window.removeEventListener('focus',focus);};
 },[identity,studyId,subject?.id]);
 useEffect(()=>{onDirty(!!editing,!!editing&&(busy||!!retry));return()=>onDirty(false);},[editing,busy,retry]);
 async function submit(e){
  e.preventDefault();if(busy||inFlight.current||!editing||!current(epoch.current))return;
  const f=Object.fromEntries(new FormData(e.currentTarget));
  const body=retry??{requestKey:crypto.randomUUID(),subjectId:editing.subjectId,measures:f.measures.trim(),...(editing.id?
    {parentId:editing.id,outcome:f.outcome}:{happened:f.happened,eventName:f.eventName.trim(),severity:f.severity,serious:f.serious==='yes',outcome:'tracking'})};
  if(!body.measures||!editing.id&&!body.eventName)return setError('请补全事件和处置记录。');
  const t=++epoch.current;inFlight.current=true;setBusy(true);setNotice('');setError('');
  try{
   const matches=r=>r?.studyId===studyId&&r.subjectId===body.subjectId&&r.requestKey===body.requestKey&&r.eventId;
   let saved;
   try{
    saved=await client.request(path,{method:'POST',body});
    if(!matches(saved))throw Object.assign(Error(),{unknown:true});
   }catch(failure){
    if(!current(t))return;
    if(!failure.unknown&&!(failure.status>=500))throw failure;
    setNotice('正在核对保存结果…');
    try{saved=await client.request(path+'/receipts/'+encodeURIComponent(body.requestKey));}
    catch(read){
     if([401,403].includes(read.status))throw read;
     throw Object.assign(Error(),{unknown:true});
    }
   }
   if(!current(t))return;
   if(!matches(saved))throw Object.assign(Error(),{unknown:true});
   setNotice(editing.id?'已记录转归。':'已登记不良事件。');setEditing(null);setRetry(null);
   inFlight.current=false;await load();
  }catch(e){
   if(!current(t))return;
   setNotice('');
   if(e.unknown||e.status>=500){setRetry(body);setError('保存结果待核对。请使用原请求重试，不要重新登记。');}
   else{setError(e.message);if([401,403,404,409].includes(e.status)){setPage(null);setEditing(null);setRetry(null);}}
  }finally{inFlight.current=false;if(current(t))setBusy(false);}
 }
 const start=x=>{setEditing(x);setNotice('');setError('');};
 return <Card title="不良事件">
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
  {!page&&(busy?<p role="status">正在读取不良事件…</p>:<Button onClick={()=>load()}>重新读取</Button>)}
  {page&&<>
   {subject&&!editing&&<a href={subjectUrl('s03',studyId)+'#safety'}>查看全研究不良事件</a>}
   {page.canRecord&&!editing&&(subject?(active?<Button primary disabled={busy} onClick={()=>start({subjectId:subject.id})}>登记不良事件</Button>:<p>当前受试者未在执行期，不能新增事件。</p>):<a href={subjectUrl('s03',studyId)+'#select-safety'}>选择受试者登记事件</a>)}
   {editing&&<form className="safety-editor" onSubmit={submit}>
    <h3>{editing.id?editing.code+' · '+editing.eventName+' · 记录转归':'登记不良事件'}</h3>
    <p>只填写去标识化记录。涉及严重不良事件，请按研究规定另行报告。</p>
    <fieldset disabled={busy||!!retry}>
    {editing.id?<label>转归<select name="outcome" required><option value="">请选择</option>{['recovered','residual','other'].map(k=><option key={k} value={k}>{result[k]}</option>)}</select></label>:<>
     <label>事件名称<input name="eventName" required maxLength={100}/></label>
     <label>发生日期<input type="date" name="happened" min={day(enrollment.enrolledAt)} max={day(new Date())} required/></label>
     <label>严重程度<select name="severity" required><option value="">请选择</option>{Object.entries(severity).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
     <label>是否为严重不良事件<select name="serious" required><option value="">请选择</option><option value="no">否</option><option value="yes">是</option></select></label>
    </>}
    <label className="safety-measures">{editing.id?'转归说明':'已采取的措施'}<textarea name="measures" required maxLength={500}/></label>
    </fieldset>
    <div className="ep-actions"><Button type="submit" primary disabled={busy}>{retry?'按原请求重试':editing.id?'保存转归':'保存事件'}</Button>
    <Button type="button" disabled={busy||!!retry} onClick={()=>start(null)}>取消</Button></div>
   </form>}
   {!page.items.length&&!editing&&<p>尚未登记不良事件。</p>}
   <ul>{page.items.map(x=><li key={x.id} className="sw-event">
    {!subject&&<a href={subjectUrl('s04',studyId,x.subjectId)+'#safety'}>{x.code}</a>}
    <strong>{x.happened} · {x.eventName}</strong> · {severity[x.severity]} · {x.serious?'严重不良事件':'非严重不良事件'} · {result[x.outcome]}
    <p>{x.measures}</p>{x.followup&&<p>转归记录（{day(x.updatedAt)}） {x.followup}</p>}
    {page.canRecord&&x.outcome==='tracking'&&!editing&&<Button disabled={busy} onClick={()=>start(x)}>记录转归</Button>}
   </li>)}</ul>
   {page.next&&<Button disabled={busy} onClick={()=>load(page.next)}>读取更多事件</Button>}
  </>}
 </Card>;
}
