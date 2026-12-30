import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Button} from './Components.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import GovernanceSectionHeader from './GovernanceSectionHeader.jsx';
import {useDirectoryIdentity} from './DirectoryState.jsx';
import {createAuthClient} from '../../src/auth-session.js';
import {createAcademicContentClient} from '../../src/academic-content-client.js';
import {academicHref,readAcademicRoute} from '../../src/academic-content-route.js';
import {normalizeDraft,canonicalContent} from '../../server/academic-content/contract.mjs';
import {validatePublication,safeUrl} from '../../server/academic-content/policy.mjs';
import {sourceKind,sourceFields,chooseSource} from '../../src/academic-content-source.js';
import './academic-content.css';
import {AcademicReading,autoSummary} from './AcademicReading.jsx';
const types={news:'资讯',progress:'研究进展',notice:'项目通知',event:'活动'},states={draft:'草稿',published:'已发布',withdrawn:'已撤下'},phases={upcoming:'即将举行',ongoing:'进行中',past:'活动回顾',cancelled:'已取消'};
const blank=()=>({title:'',type:'news',body:'',summary:'',source:'',sourceUrl:'',rights:'',audience:'members',resources:[],event:null});
const date=value=>value?new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'';
const localTime=value=>value?new Date(Date.parse(value)+8*3600000).toISOString().slice(0,16):'';
const isoTime=value=>value?new Date(value+':00+08:00').toISOString():'';
function initialFilter(){try{const r=readAcademicRoute('g02',location.search);return{status:r?.status??'all',type:r?.type??'all',q:r?.q??'',page:r?.page??1};}catch{return{status:'all',type:'all',q:'',page:1};}}
export {AcademicReading} from './AcademicReading.jsx';
export function AcademicManagement(){
 const identity=useDirectoryIdentity();
 try{readAcademicRoute('g02',location.search);}catch(e){return <section className="academic-content academic-card"><GovernanceSectionHeader title="资讯与活动"/><p role="alert">{e.message}</p><a href={academicHref({management:true})}>返回内容列表</a></section>;}
 if(identity.checking||identity.unavailable||!identity.user.authenticated)return <section className="academic-content academic-card"><GovernanceSectionHeader title="资讯与活动"/><p role="status">{identity.checking?'正在核对身份…':identity.unavailable?'身份暂时无法核对，请稍后重试。':'请登录具有管理权限的账号。'}</p><a href="/pages/p003/?returnTo=%2Fpages%2Fg02%2F%3Fview%3Dacademic-content">前往登录</a></section>;
 return <ContentManager key={identity.identityKey} actor={identity.identityKey} principal={{accountId:identity.user.id,authVersion:identity.user.authVersion}}/>;
}
function ContentManager({actor,principal}){
 const auth=useMemo(()=>createAuthClient({tenantSlug:import.meta.env.VITE_AUTH_TENANT_SLUG}),[]),permissionBlocked=useRef(false),selectedValue=useRef(null);
 const api=useMemo(()=>createAcademicContentClient(),[]),[list,setList]=useState(null),[selected,setSelected]=useState(null),[draft,setDraft]=useState(blank),[editing,setEditing]=useState(false),[preview,setPreview]=useState(false),[filter,setFilter]=useState(initialFilter),[search,setSearch]=useState(()=>initialFilter().q),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[dialog,setDialog]=useState(null),[reason,setReason]=useState(''),[unknown,setUnknown]=useState(null),[retry,setRetry]=useState(false),[forbidden,setForbidden]=useState(false),[conflict,setConflict]=useState(false),[latest,setLatest]=useState(null),[auditHistory,setHistory]=useState(null),[historyOpen,setHistoryOpen]=useState(false),[publicationSuccess,setPublicationSuccess]=useState(null);
 const alive=useRef(true),generation=useRef(0),flight=useRef(false),detailSeq=useRef(0),historySeq=useRef(0),selectedId=useRef(null),base=useRef(canonicalContent(blank())),head=useRef(null),returnFocus=useRef(null),pendingListFocus=useRef(null),scroll=useRef(0),key='rh-f03-management-operation';
 const [manualSource,setManualSource]=useState(false),priorSource=useRef(null);
 const source=sourceKind(draft)||(manualSource?'other':'');
 function resetSource(){priorSource.current=null;setManualSource(false);}
 function selectSource(kind){
  if(kind===source)return;
  if(kind==='original')priorSource.current=sourceFields(draft);
  setManualSource(kind==='other');
  setDraft(chooseSource(draft,kind,priorSource.current));
  setError('');setNotice('');
 }
 const dirty=editing&&canonicalContent(draft)!==base.current,blocked=busy||!!unknown;
 function deny(e){setError(e.message);if(e.status===409){setConflict(true);setDialog(null);}if([401,403].includes(e.status)){permissionBlocked.current=true;detailSeq.current++;historySeq.current++;setBusy(flight.current);setForbidden(true);setList(null);setDialog(null);setPreview(false);setHistory(null);}}
 async function load(){const n=++generation.current;try{const value=await api.adminList({...filter,page:String(filter.page)});if(permissionBlocked.current){const me=await auth.me();if(!alive.current||n!==generation.current)return;if(!me||me.accountId!==principal.accountId||me.authVersion!==principal.authVersion){setError('登录身份已变化，请重新进入管理页。');window.dispatchEvent(new Event('qiyan:auth-refresh'));return;}const id=selectedId.current;if(id){const current=await api.adminDetail(id);if(!alive.current||n!==generation.current)return;if(current.revision!==selectedValue.current?.revision){setConflict(true);setLatest(current);setNotice('权限已核对，原输入仍保留；请先核对最新保存内容。');}}}if(alive.current&&n===generation.current){permissionBlocked.current=false;setList(value);setForbidden(false);setError('');if(value.page!==filter.page)setFilter(f=>({...f,page:value.page}));}}catch(e){if(alive.current&&n===generation.current)deny(e);}}
 useEffect(()=>{alive.current=true;void load();return()=>{alive.current=false;generation.current++;};},[filter.status,filter.type,filter.q,filter.page]);
 useEffect(()=>{const stop=e=>{if(dirty||unknown){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',stop);return()=>window.removeEventListener('beforeunload',stop);},[dirty,unknown]);
 useEffect(()=>{const check=()=>{if(document.visibilityState==='visible')void load();};window.addEventListener('focus',check);document.addEventListener('visibilitychange',check);return()=>{window.removeEventListener('focus',check);document.removeEventListener('visibilitychange',check);};},[filter]);
 function apply(item){historySeq.current++;selectedId.current=item.id;selectedValue.current=item;setSelected(item);setDraft(item.draft);base.current=canonicalContent(item.draft);setEditing(true);setHistoryOpen(false);setHistory(null);setConflict(false);setLatest(null);window.history.replaceState(null,'',academicHref({...filter,management:true,id:item.id}));}
 async function open(id){if(blocked||dirty)return;const n=++detailSeq.current;returnFocus.current=document.activeElement;scroll.current=document.querySelector('.platform-main')?.scrollTop??0;setBusy(true);setError('');try{const item=await api.adminDetail(id);if(alive.current&&n===detailSeq.current){resetSource();apply(item);requestAnimationFrame(()=>head.current?.focus());}}catch(e){if(alive.current&&n===detailSeq.current)deny(e);}finally{if(alive.current&&n===detailSeq.current)setBusy(false);}}
 async function recover(op=unknown){if(!op||flight.current)return;flight.current=true;setBusy(true);try{const v=await api.operation(op);if(!alive.current)return;if(v.state==='unsubmitted'){setUnknown(op);setRetry(true);setNotice('原操作尚未提交，可明确重试原内容。');return;}if(v.state==='superseded'&&(v.status==='deleted'||op.action==='delete')){
    sessionStorage.removeItem(key);setUnknown(null);setRetry(false);setDialog(null);leave(false);setList(null);
    setNotice(v.status==='deleted'?'该内容已删除。':'内容已更新，本次未删除。请重新核对后再操作。');
    await load();return;
   }
   if(v.state==='superseded'){const current=await api.adminDetail(op.id);if(!alive.current)return;historySeq.current++;selectedId.current=current.id;selectedValue.current=current;setSelected(current);window.history.replaceState(null,'',academicHref({...filter,management:true,id:current.id}));setDraft(op.body.draft??current.draft);base.current=canonicalContent(current.draft);setEditing(true);setLatest(current);setHistory(null);setHistoryOpen(false);setUnknown(null);setRetry(false);setDialog(null);setConflict(true);sessionStorage.removeItem(key);setNotice('原操作未提交，内容已变化。原输入仍保留，请核对最新版本后处理。');return;}
   if(op.action!=='delete'){
    // A valid old receipt does not imply the content still exists.
    try{await api.adminDetail(v.result.content.id);}
    catch(e){
     if(e.status!==404)throw e;
     if(!alive.current)return;
     sessionStorage.removeItem(key);setUnknown(null);setRetry(false);setDialog(null);leave(false);setList(null);
     setNotice('原操作已完成，但该内容已不存在。');await load();return;
    }
    if(!alive.current)return;
   }
   sessionStorage.removeItem(key);setUnknown(null);setRetry(false);complete(op,v.result.content);if(!['publish','delete'].includes(op.action))setNotice('已核对原操作结果。');await load();
  }catch(e){if(alive.current)deny(e);}finally{flight.current=false;if(alive.current)setBusy(false);}}
 useEffect(()=>{let saved;try{saved=JSON.parse(sessionStorage.getItem(key)??'null');if(saved?.actor===actor){setUnknown(saved.operation);if(saved.operation.body.draft){setDraft(saved.operation.body.draft);setEditing(true);}void recover(saved.operation);}else sessionStorage.removeItem(key);}catch{setError('上次操作结果需要核对，请保留当前输入。');}
  if(!saved){try{const route=readAcademicRoute('g02',location.search);if(route?.id)void open(route.id);}catch(e){setError(e.message);}}
 },[actor]);
 useEffect(()=>{if(unknown)void recover(unknown);},[unknown?.body?.requestKey]);
 async function send(original){if(flight.current)return null;const op={...original,displayTitle:original.displayTitle??original.body?.draft?.title??selected?.draft?.title??''};flight.current=true;setBusy(true);setError('');try{sessionStorage.setItem(key,JSON.stringify({actor,operation:op}));const v=await api.mutate(op);if(!alive.current)return null;sessionStorage.removeItem(key);setUnknown(null);setRetry(false);complete(op,v.content);await load();return v.content;
  }catch(e){if(alive.current){deny(e);if(e.unknown){setUnknown(op);setRetry(false);}else{
   sessionStorage.removeItem(key);
   if((op.action==='delete'||op.fromList)&&[404,409].includes(e.status)){
    setDialog(null);setList(null);setConflict(false);
    setNotice(e.status===409?'内容已更新，本次未'+(op.fromList?'撤下':'删除')+'。请重新核对后再操作。':'内容已不存在，列表已刷新。');
    await load();
   }
  }}return null;}finally{flight.current=false;if(alive.current)setBusy(false);}}
 function complete(op,item){
  setDialog(null);
  if(op.action==='delete'){
   setList(null);setConflict(false);setNotice('已删除“'+item.draft.title+'”。');
   pendingListFocus.current={id:null,top:0};
  }
  else if(op.action==='withdraw'&&op.fromList){
   setList(null);setConflict(false);setReason('');setNotice('已撤下“'+item.draft.title+'”，平台不再展示。');
   pendingListFocus.current={id:item.id,top:scroll.current};
  }
  else if(op.action==='publish'){leave(false);setList(null);setPublicationSuccess({id:item.id,title:op.wasPublished?'更新发布成功':'发布成功'});setNotice('');}
  else{apply(item);setNotice(op.action==='withdraw'?'已撤下，平台不再交付此内容。':'草稿已保存。');}
 }
 function focusField(label,index=0){requestAnimationFrame(()=>{const parent=head.current?.closest('.academic-content'),node=[...(parent?.querySelectorAll('label')??[])].filter(x=>x.textContent.startsWith(label))[index];node?.querySelector('input,textarea,select')?.focus();});}
 function focusDraftError(){if(!draft.title.trim()){focusField('标题');return;}if(draft.sourceUrl)try{safeUrl(draft.sourceUrl);}catch{focusField('原始来源HTTPS链接');return;}for(let i=0;i<draft.resources.length;i++){const r=draft.resources[i];if(!r.label.trim()){focusField('资料名称',i);return;}try{safeUrl(r.url);}catch{focusField('HTTPS原站链接',i);return;}}focusField('结束时间');}
 async function save(){let normalized;try{normalized=normalizeDraft(draft);}catch(e){setPreview(false);setError(e.message);focusDraftError();return null;}return send({action:selected?'save':'create',id:selected?.id??null,body:{requestKey:crypto.randomUUID(),...(selected?{baseRevision:selected.revision}:{}),draft:normalized}});}
 async function publishPrepare(){if(blocked)return;
  if(!source&&draft.title.trim()&&draft.body.trim()){
   setPreview(false);setError('请选择内容来源。');
   requestAnimationFrame(()=>head.current?.closest('.academic-content')?.querySelector('[name="academic-source"]')?.focus());return;
  }
  const item=dirty||!selected?await save():selected;if(!item)return;try{validatePublication(item.draft);}catch(e){setPreview(false);setError(e.message);const d=item.draft;focusField(e.code==='CONTENT_AUDIENCE_CONFLICT'?'简要说明':e.code?.startsWith('CONTENT_EVENT_')&&e.code!=='CONTENT_EVENT_INCOMPLETE'?'正文':!d.body?'正文':!d.source?'来源说明':!d.rights?'内容使用依据':d.resources.some(r=>!r.rights)?'该资料使用依据':!d.event?.startAt?'开始时间':!d.event?.endAt?'结束时间':!d.event?.speaker&&!d.event?.organizer?'讲者':!d.event?.mode?'举办方式':!d.event?.place?'地点或参与说明':'取消说明');return;}setDialog({kind:'publish',item,trigger:document.activeElement});}
 function close(){if(blocked)return;if(dirty){setDialog({kind:'leave',trigger:document.activeElement});return;}leave();}
 function leave(restoreFocus=true){resetSource();setNotice('');detailSeq.current++;historySeq.current++;selectedId.current=null;selectedValue.current=null;setEditing(false);setSelected(null);setDraft(blank());base.current=canonicalContent(blank());setPreview(false);setError('');window.history.replaceState(null,'',academicHref({...filter,management:true}));if(restoreFocus)requestAnimationFrame(()=>{if(returnFocus.current?.isConnected)returnFocus.current.focus({preventScroll:true});document.querySelector('.platform-main')?.scrollTo({top:scroll.current});});}
 function dismissPublicationSuccess(){pendingListFocus.current={id:publicationSuccess.id,top:scroll.current};setPublicationSuccess(null);}
 useEffect(()=>{if(publicationSuccess||busy||!pendingListFocus.current||!list&&!error)return;const pending=pendingListFocus.current;pendingListFocus.current=null;requestAnimationFrame(()=>{if(!alive.current)return;const row=[...document.querySelectorAll('.academic-table tr[data-content-id]')].find(e=>e.dataset.contentId===pending.id),target=row?.querySelector('button')??head.current;target?.focus({preventScroll:true});document.querySelector('.platform-main')?.scrollTo({top:row?pending.top:0});});},[publicationSuccess,busy,list,error]);
 function edit(name,value){setDraft(d=>({...d,[name]:value,...(name==='body'&&(!d.summary||d.summary===autoSummary(d.body))?{summary:autoSummary(value)}:{}),...(name==='type'&&value==='event'?{event:{startAt:'',endAt:'',speaker:'',organizer:'',place:'',...d.event,mode:d.event?.mode||'offline'}}:{})}));setNotice(name==='type'&&draft.type==='event'&&value!=='event'&&draft.event?'活动安排已保留在草稿，切回活动可继续编辑。':'');}
 function eventEdit(name,value){setDraft(d=>({...d,event:{startAt:'',endAt:'',speaker:'',organizer:'',mode:'offline',place:'',allDay:false,cancelled:false,cancellationReason:'',...d.event,[name]:value}}));}
 function resourceEdit(index,name,value){setDraft(d=>({...d,resources:d.resources.map((r,i)=>i===index?{...r,[name]:value}:r)}));}
 function field(name,label,max,area=false){const Input=area?'textarea':'input';return <label>{label}<Input aria-label={label} value={draft[name]??''} maxLength={max} rows={area?5:undefined} disabled={blocked} onChange={e=>edit(name,e.target.value)}/></label>;}
 if(forbidden)return <section className="academic-content academic-card"><GovernanceSectionHeader title="资讯与活动"/><p role="alert">{error}</p><Button onClick={load}>重新核对权限</Button></section>;
 return <section className="academic-content" aria-busy={busy}><GovernanceSectionHeader title={editing?'编辑内容':'资讯与活动'} description={editing?undefined:'维护资讯、研究进展、项目通知与活动。'} headingRef={head} backLabel={editing?'返回内容列表':'返回治理总览'} onBack={editing?close:undefined} disabled={blocked}/>
  {error&&<p role="alert">{error}</p>}{!editing&&error&&<Button disabled={blocked} onClick={load}>重新读取列表</Button>}{notice&&<p role="status">{notice}</p>}
  {conflict&&editing&&selected&&<section className="academic-card"><h3>内容已由其他操作更新</h3><p>你的输入仍保留，请先核对最新保存内容，不会自动覆盖或重试。</p><Button disabled={blocked} onClick={async()=>{const id=selected.id,n=detailSeq.current;try{const v=await api.adminDetail(id);if(alive.current&&selectedId.current===id&&n===detailSeq.current)setLatest(v);}catch(e){if(alive.current&&selectedId.current===id&&n===detailSeq.current)deny(e);}}}>读取最新保存内容</Button>{latest&&<><details><summary>查看最新保存内容</summary><AcademicReading item={latest.draft} preview/></details><Button disabled={blocked} onClick={()=>{selectedValue.current=latest;setSelected(latest);base.current=canonicalContent(latest.draft);setConflict(false);setLatest(null);setError('');setNotice('已核对最新内容，保留了你的输入；请检查后再保存或发布。');}}>已核对，保留当前输入继续编辑</Button></>}</section>}
  {unknown&&<div className="academic-card"><p>原{({create:'创建',save:'保存',publish:'发布',withdraw:'撤下',delete:'删除'})[unknown.action]}结果待核对，暂不能重复提交。{unknown.displayTitle??unknown.body?.draft?.title??''}</p><Button disabled={busy} onClick={()=>recover()}>核对原操作结果</Button>{retry&&<Button disabled={busy} onClick={()=>send(unknown)}>使用原内容重试</Button>}</div>}
  {!editing?<><form className="academic-toolbar academic-filters" onSubmit={e=>{e.preventDefault();setFilter(f=>({...f,q:search,page:1}));}}><label>发布状态<select aria-label="发布状态" value={filter.status} onChange={e=>setFilter(f=>({...f,status:e.target.value,page:1}))}>{[['all','全部状态'],...Object.entries(states)].map(([v,l])=><option value={v} key={v}>{l}</option>)}</select></label><label>类型<select aria-label="类型" value={filter.type} onChange={e=>setFilter(f=>({...f,type:e.target.value,page:1}))}><option value="all">全部类型</option>{Object.entries(types).map(([v,l])=><option value={v} key={v}>{l}</option>)}</select></label><label>标题或摘要<input value={search} maxLength={200} onChange={e=>setSearch(e.target.value)}/></label><Button type="submit" disabled={blocked}>查询</Button><Button primary className="academic-new-content" disabled={blocked||!list} onClick={()=>{resetSource();setNotice('');historySeq.current++;selectedId.current=null;selectedValue.current=null;setSelected(null);setDraft(blank());base.current=canonicalContent(blank());setEditing(true);setPreview(false);setError('');}}>新建内容</Button></form>
   {!list&&!error&&<p role="status">正在读取内容…</p>}{list?.items.length===0&&<p>暂无符合条件的内容。可清空筛选或新建内容。</p>}<div className="academic-table"><table><thead><tr>{['标题','类型','状态／范围','最近修改','操作'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{list?.items.map(item=><tr key={item.id} data-content-id={item.id}><td>{item.draft.title}</td><td>{types[item.draft.type]}</td><td>{states[item.status]}{item.hasUnpublishedChanges?' · 有未发布修改':''}<br/>{item.draft.audience==='public'?'公开':'hub内部成员可见'}</td><td>{date(item.updatedAt)}</td><td><div className="academic-toolbar"><Button disabled={blocked} onClick={()=>open(item.id)}>编辑</Button>
    {item.status==='published'&&<Button disabled={blocked} onClick={e=>{
     scroll.current=document.querySelector('.platform-main')?.scrollTop??0;setReason('');setError('');setNotice('');
     setDialog({kind:'withdraw',fromList:true,item,trigger:e.currentTarget});
    }}>撤下</Button>}
    {list.canDelete===true&&<Button danger disabled={blocked} onClick={e=>{setError('');setNotice('');setDialog({kind:'delete',item,trigger:e.currentTarget});}}>删除</Button>}
   </div></td></tr>)}</tbody></table></div>{list&&<div className="academic-toolbar"><span>共{list.total}项 · 第{list.page}页</span><Button disabled={blocked||filter.page===1} onClick={()=>setFilter(f=>({...f,page:f.page-1}))}>上一页</Button><Button disabled={blocked||list.page*20>=list.total} onClick={()=>setFilter(f=>({...f,page:f.page+1}))}>下一页</Button></div>}
  </>:<><div className="academic-toolbar"><Button disabled={blocked} onClick={()=>setPreview(v=>!v)}>{preview?'继续编辑':'预览'}</Button><span>{dirty?'有未保存修改':selected?'已保存':'新草稿'}</span></div>
   {preview?<section className="academic-card"><p>草稿预览，仅管理者可见。</p><AcademicReading item={draft} preview/></section>:<div className="academic-form"><section className="academic-card"><h3>内容</h3><label>内容类型<select aria-label="内容类型" value={draft.type} disabled={blocked} onChange={e=>edit('type',e.target.value)}>{Object.entries(types).map(([v,l])=><option value={v} key={v}>{l}</option>)}</select></label>{field('title','标题（必填）',120)}{field('body','正文（发布必填）',20000,true)}{field('summary','简要说明（留空时取正文首段）',500,true)}</section>
   {draft.type==='event'&&<section className="academic-card"><h3>活动安排（北京时间）</h3><div className="academic-columns">{[['startAt','开始时间'],['endAt','结束时间']].map(([k,l])=><label key={k}>{l}<input type="datetime-local" value={localTime(draft.event?.[k])} disabled={blocked} onChange={e=>eventEdit(k,isoTime(e.target.value))}/></label>)}</div>{[['speaker','讲者'],['organizer','组织'],['place','地点或参与说明']].map(([k,l])=><label key={k}>{l}<input value={draft.event?.[k]??''} maxLength={k==='place'?1000:500} disabled={blocked} onChange={e=>eventEdit(k,e.target.value)}/></label>)}<label>举办方式<select aria-label="举办方式" value={draft.event?.mode??'offline'} disabled={blocked} onChange={e=>eventEdit('mode',e.target.value)}>{[['offline','线下'],['online','线上'],['hybrid','线上及线下']].map(([v,l])=><option value={v} key={v}>{l}</option>)}</select></label><label className="academic-check"><input type="checkbox" checked={draft.event?.cancelled??false} disabled={blocked} onChange={e=>eventEdit('cancelled',e.target.checked)}/>活动已取消</label>{draft.event?.cancelled&&<label>取消说明<input value={draft.event.cancellationReason??''} disabled={blocked} onChange={e=>eventEdit('cancellationReason',e.target.value)}/></label>}</section>}
   <section className="academic-card"><h3>来源与可见范围</h3>
    <div className="academic-columns">
     <div className="academic-source" role="radiogroup" aria-label="内容来源"><span>内容来源（发布必选）</span>
      <div className="academic-toolbar">{[['original','本团队原创'],['other','转载或其他来源']].map(([kind,label])=>
       <label key={kind} className="academic-check"><input type="radio" name="academic-source" checked={source===kind} disabled={blocked} onChange={()=>selectSource(kind)}/>{label}</label>)}</div>
     </div>
     <label>可见范围<select aria-label="可见范围" value={draft.audience} disabled={blocked} onChange={e=>edit('audience',e.target.value)}><option value="members">hub内部成员可见</option><option value="public">公开</option></select></label>
    </div>
    {source==='other'&&<>
     <div className="academic-columns">{field('source','来源说明（发布必填）',1000)}{field('sourceUrl','原始来源HTTPS链接（选填）',2048)}</div>
     {field('rights','内容使用依据（发布必填）',1000)}
    </>}
   </section>
   <section className="academic-card"><h3>资料与回放（选填）</h3>{draft.resources.map((r,i)=><fieldset key={i}><legend>资料{i+1}</legend>{[['label','资料名称'],['url','HTTPS原站链接'],['rights','该资料使用依据']].map(([k,l])=><label key={k}>{l}<input value={r[k]??''} disabled={blocked} maxLength={k==='url'?2048:k==='rights'?1000:120} onChange={e=>resourceEdit(i,k,e.target.value)}/></label>)}<label>资料范围<select aria-label="资料范围" value={r.audience} disabled={blocked} onChange={e=>resourceEdit(i,'audience',e.target.value)}><option value="members">仅成员</option><option value="public">公开</option></select></label><Button disabled={blocked} onClick={()=>setDraft(d=>({...d,resources:d.resources.filter((_,n)=>n!==i).map(({key,...rest})=>rest)}))}>移除此资料链接</Button></fieldset>)}<Button disabled={blocked||draft.resources.length>=20} onClick={()=>setDraft(d=>({...d,resources:[...d.resources,{label:'',url:'',rights:'',audience:d.audience}]}))}>添加资料链接</Button></section></div>}
   <div className="academic-toolbar academic-actions"><Button primary disabled={blocked||conflict||(selected?.status==='published'&&!selected.hasUnpublishedChanges&&!dirty)} loading={busy} onClick={publishPrepare}>{selected?.status==='published'?'更新发布':'发布'}</Button><Button disabled={blocked||conflict||!!selected&&!dirty} onClick={save}>保存草稿</Button>{selected?.status==='published'&&<Button danger disabled={blocked||dirty||conflict} onClick={()=>{setReason('');setDialog({kind:'withdraw',item:selected,trigger:document.activeElement});}}>撤下</Button>}{selected?.status==='published'&&<a href={academicHref({id:selected.id})} target="_blank" rel="noopener noreferrer">查看前台</a>}</div>
   {selected&&<details open={historyOpen} onToggle={async e=>{setHistoryOpen(e.currentTarget.open);if(e.currentTarget.open&&!auditHistory){const n=historySeq.current,id=selected.id;try{const v=await api.history(id);if(alive.current&&n===historySeq.current&&selectedId.current===id)setHistory(v);}catch(e){if(alive.current&&n===historySeq.current&&selectedId.current===id)deny(e);}}}}><summary>管理历史</summary>{auditHistory?.items.map(x=><p key={x.revision}>{({create:'新建草稿',save:'保存草稿',publish:'发布',withdraw:'撤下'})[x.action]} · {date(x.createdAt)} {x.reason}</p>)}</details>}
  </>}
  {publicationSuccess&&<ConfirmDialog title={publicationSuccess.title} acknowledgeOnly confirmLabel="知道了" danger={false} returnFocus={head.current} fallbackFocus={head.current} onConfirm={dismissPublicationSuccess} onCancel={dismissPublicationSuccess}/>}
  {dialog&&<ConfirmDialog title={dialog.kind==='delete'?'删除这份内容？':dialog.kind==='publish'?'发布这份内容？':dialog.kind==='withdraw'?'撤下这份内容？':'放弃未保存修改？'} confirmLabel={dialog.kind==='delete'?'确认删除':dialog.kind==='publish'?'确认发布':dialog.kind==='withdraw'?'确认撤下':'放弃修改并返回'} danger={dialog.kind!=='publish'} returnFocus={dialog.trigger} busy={busy} confirmDisabled={!!unknown||dialog.kind==='withdraw'&&!reason.trim()} onCancel={()=>setDialog(null)} onConfirm={async()=>{if(dialog.kind==='leave'){setDialog(null);leave();return;}const op={action:dialog.kind,...(dialog.fromList?{fromList:true,displayTitle:dialog.item.draft.title}:{}),wasPublished:dialog.item.status==='published',id:dialog.item.id,body:{requestKey:crypto.randomUUID(),baseRevision:dialog.item.revision,...(dialog.kind==='withdraw'?{reason:reason.trim()}:{})}};await send(op);}}>
   {dialog.kind==='delete'?<>
    <p>将删除“{dialog.item.draft.title}”。{dialog.item.status==='published'?'已发布内容和资料链接将同时下线。':''}</p>
    <p>删除后无法编辑或重新发布，历史记录保留。{dialog.item.status==='published'?'如需暂时下线，请取消并选择“撤下”。':''}</p>
   </>:dialog.kind==='leave'?<p>未保存的输入将被放弃，可取消后先保存草稿。</p>:<><p>{dialog.item.draft.title}</p>{dialog.kind==='withdraw'&&dialog.item.hasUnpublishedChanges?<p>本条还有未发布的修改，撤下将停止展示当前已发布版本，草稿保留。</p>:<p>可见范围：{dialog.item.draft.audience==='public'?'公开':'hub内部成员可见'}；来源：{dialog.item.draft.source||'未填写'}</p>}{dialog.kind==='publish'?<><p>确认来源、正文及各项资料已取得对应展示范围的使用依据。更新发布将替换前台当前版本。</p><p>公众可见资料{dialog.item.draft.resources.filter(r=>r.audience==='public').length}项；仅成员资料{dialog.item.draft.resources.filter(r=>r.audience==='members').length}项，公众不会看到其信息。</p></>:<><p>平台将停止交付该内容及资料链接，管理记录保留。</p><label>撤下原因<textarea value={reason} maxLength={1000} disabled={busy} onChange={e=>setReason(e.target.value)}/></label></>}</>}
   {error&&<p role="alert">{error}</p>}{unknown&&<div><p>原操作结果待核对，不会重复提交。</p><Button disabled={busy} onClick={()=>recover()}>核对原操作结果</Button>{retry&&<Button disabled={busy} onClick={()=>send(unknown)}>使用原内容重试</Button>}</div>}
  </ConfirmDialog>}
 </section>;
}
