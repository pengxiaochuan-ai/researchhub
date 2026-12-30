import {displayDate} from '../../src/display-date.mjs';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Button} from './Components.jsx';
import {createAuthClient} from '../../src/auth-session.js';
import {createGovernanceAuditClient,createAuditEpoch,auditLoginTarget,readAuditFilters} from '../../src/governance-audit-session.js';
import './workflow-pages.css';
import './governance-audit.css';
const time=v=>displayDate(v,'second');
export function AuditDetail({detail}){
 const {evidence,navigation}=detail;
 const changes=evidence.changes??[];
 return <>
  <dl>
   <dt>操作</dt><dd>{detail.actionLabel}</dd>
   <dt>对象</dt><dd>{detail.objectLabel||'未记录对象名称'}</dd>
   <dt>结果</dt><dd>{detail.result}</dd>
   {changes.length>0&&<><dt>变更内容</dt><dd>
    <table className="ga-changes" aria-label="操作前后变化">
     <thead><tr><th scope="col">项目</th><th scope="col">操作前</th><th scope="col">操作后</th></tr></thead>
     <tbody>{changes.map(x=><tr key={x.label}><th scope="row">{x.label}</th><td>{x.before??'未记录'}</td><td>{x.after??'未记录'}</td></tr>)}</tbody>
    </table>
   </dd></>}
   <dt>核对依据</dt><dd>{evidence.label}</dd>
   {evidence.fields.map(x=><React.Fragment key={x.label}><dt>{x.label}</dt><dd>{x.value}</dd></React.Fragment>)}
  </dl>
  {navigation&&<a href={navigation.href}>{navigation.label}</a>}
  <details><summary>记录标识</summary><p>记录编号：{detail.id}</p>
   {detail.objectId&&<p>对象标识：{detail.objectId}</p>}
   {detail.actionCode&&<p>操作代码：{detail.actionCode}</p>}
  </details>
 </>;
}

function ActionOptions({data}){
 if(!data)return null;
 const current=new Set(data.items.map(item=>item.actionCode));
 const options=items=>items.map(x=><option key={x.value} value={x.value}>{x.label}</option>);
 const recent=data.actionOptions.filter(x=>current.has(x.value));
 if(!recent.length)return options(data.actionOptions);
 return <>
  <optgroup label="本页操作">{options(recent)}</optgroup>
  <optgroup label="其他类型">{options(data.actionOptions.filter(x=>!current.has(x.value)))}</optgroup>
 </>;
}
export default function GovernanceAudit(){
 const api=useMemo(()=>createGovernanceAuditClient(),[]),auth=useMemo(()=>createAuthClient({tenantSlug:import.meta.env.VITE_AUTH_TENANT_SLUG}),[]),epoch=useMemo(()=>createAuditEpoch(),[]);
 const initial=useMemo(()=>readAuditFilters(location.search),[]);
 const[data,setData]=useState(null),[detail,setDetail]=useState(null),[selected,setSelected]=useState(null),[error,setError]=useState(''),[detailError,setDetailError]=useState(''),[busy,setBusy]=useState(false),[detailBusy,setDetailBusy]=useState(false),[action,setAction]=useState(initial.action??''),[target,setTarget]=useState(initial.target??''),[query,setQuery]=useState(initial);
 const viewer=useRef(history.state?.auditViewer??null);
 const latest=useRef(query),detailVersion=useRef(0),previousPages=useRef(Array.isArray(history.state?.auditPages)?history.state.auditPages.slice(-100):[]);latest.current=query;
 function clear(){epoch.advance();detailVersion.current++;setData(null);setDetail(null);setSelected(null);setDetailError('');setDetailBusy(false);}
 async function load(q){
  clear();const n=epoch.current();setBusy(true);setError('');
  try{
   const identity=await auth.me();
   if(!epoch.isCurrent(n))return;
   if(!identity){
    const returnTo=auditLoginTarget(location.pathname+location.search+location.hash)??'/pages/p01/';
    location.replace('/pages/p003/?'+new URLSearchParams({returnTo}));return;
   }
   const actor=JSON.stringify([identity.tenantId,identity.accountId,identity.authVersion]);
   const switched=viewer.current!==null&&actor!==viewer.current;
   const unbound=!viewer.current&&!!(q.skip||q.cursor);
   viewer.current=actor;
   if(switched||unbound){
    previousPages.current=[];
    const first=switched?{take:20,skip:0}:{...q,skip:0,cursor:undefined};
    setAction(first.action??'');setTarget(first.target??'');setQuery(first);return;
   }
   const params=new URLSearchParams(Object.entries(q).filter(([,v])=>v!==undefined));
   const path=!q.skip?auditLoginTarget('/pages/g04/?'+params):null;
   history.replaceState({auditViewer:actor,auditPages:previousPages.current},'',path??'/pages/g04/?'+params);
   const value=await api.list(q);if(epoch.isCurrent(n))setData(value);
  }catch(e){if(epoch.isCurrent(n))setError(e.message);}
  finally{if(epoch.isCurrent(n))setBusy(false);}
 }
 useEffect(()=>{void load(query);},[query]);
 useEffect(()=>{const refresh=()=>{clear();setError('');void load(latest.current);};const visible=()=>{if(document.visibilityState==='visible')refresh();};window.addEventListener('qiyan:user-change',refresh);window.addEventListener('qiyan:auth-changed',refresh);window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',visible);return()=>{epoch.advance();window.removeEventListener('qiyan:user-change',refresh);window.removeEventListener('qiyan:auth-changed',refresh);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',visible);};},[]);
 async function open(id){if(selected===id){detailVersion.current++;setSelected(null);setDetail(null);return;}setSelected(id);setDetail(null);setDetailError('');setDetailBusy(true);const n=epoch.current(),d=++detailVersion.current;try{const value=await api.detail(id);if(epoch.isCurrent(n)&&d===detailVersion.current)setDetail(value);}catch(e){if(epoch.isCurrent(n)&&d===detailVersion.current){setDetailError(e.message);if(e.status===401||e.status===403){clear();setError(e.message);}}}finally{if(epoch.isCurrent(n)&&d===detailVersion.current)setDetailBusy(false);}}
 return <main className="platform-main ga-page"><div className="wf-content"><section className="wf-panel" aria-busy={busy}>
  <h2>审计日志</h2><form className="ga-filters" onSubmit={e=>{e.preventDefault();previousPages.current=[];setQuery({take:20,skip:0,...(action?{action}:{}),...(target.trim()?{target:target.trim()}:{})});}}>
   <label>操作类型<select aria-label="操作类型" value={action} onChange={e=>setAction(e.target.value)}><option value="">全部操作</option><ActionOptions data={data}/></select></label>
   <label>对象标识<input aria-label="对象标识" value={target} maxLength={160} onChange={e=>setTarget(e.target.value)} placeholder="输入对象标识"/></label><Button type="submit" disabled={busy}>查询</Button><Button disabled={busy} onClick={()=>{setAction('');setTarget('');previousPages.current=[];setQuery({take:20,skip:0});}}>重置</Button>
  </form>
  {error&&<p role="alert">{error}</p>}{busy&&<p role="status">正在读取审计记录…</p>}
  {data&&<><ul className="wf-list ga-list">{data.items.map(item=><li key={item.id}><div className="ga-row"><div><strong>{item.actionLabel}</strong><p>{time(item.createdAt)} · {item.actorLabel}</p><p>对象：{item.objectLabel||'未记录对象名称'}</p></div><Button aria-expanded={selected===item.id} aria-controls={'audit-'+item.id} onClick={()=>void open(item.id)}>{selected===item.id?'收起详情':'查看详情'}</Button></div>
   {selected===item.id&&<section id={'audit-'+item.id} className="ga-detail" aria-label="审计详情" aria-busy={detailBusy}>{detailBusy&&<p role="status">正在核对原记录…</p>}{detailError&&<p role="alert">{detailError}</p>}{detail&&<AuditDetail detail={detail}/>}</section>}</li>)}</ul>
   {!data.items.length&&<p>没有符合条件的审计记录。</p>}<div className="ga-pagination"><span>共 {data.total} 条 · 第 {Math.floor(data.skip/data.take)+1} 页</span><Button disabled={busy||data.skip===0} onClick={()=>{const q=previousPages.current.pop();if(q)setQuery(q);}}>上一页</Button><Button disabled={busy||!data.nextCursor} onClick={()=>{previousPages.current.push(query);setQuery(q=>({...q,skip:q.skip+data.items.length,cursor:data.nextCursor}));}}>下一页</Button></div></>}
  <Button disabled={busy} onClick={()=>void load(query)}>刷新</Button>
 </section></div></main>;
}
