import React,{useEffect,useMemo,useRef,useState} from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {Button} from './Components.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import {readingDeadline,watchHubAssetReading} from '../../src/hub-asset-reading.js';
import {createHubAssetClient} from '../../src/hub-asset-client.js';
import './hub-asset-catalog.css';
import {HUB_ASSET_SUBMISSION_HREF} from '../../src/hub-asset-presentation.js';

const kinds={all:'全部类型',protocol:'研究方案',dataset:'数据集',instrument:'量表与工具',analysis:'分析结果',publication:'论文与报告'};
const states={pending:'待审核',approved:'已纳入Hub',rejected:'已退回',withdrawn:'已移出Hub'};
const actions={read:'阅读正文',cite:'引用',copy:'复制到我的课题'};
const success={submit:'纳入申请已提交。',decide:'纳入决定已保存。',withdraw:'成果已移出Hub。',request_usage:'使用申请已提交，等待作者处理。',decide_usage:'使用决定已保存。',cite:'引用已记录。',copy:'已保存到所选课题的私有草稿。',revoke_usage:'使用授权已撤回。'};
const day=value=>value?new Date(value).toLocaleDateString('zh-CN',{timeZone:'Asia/Shanghai'}):'未设置到期日';
const blank=()=>({title:'',summary:'',rightsEvidence:'',reason:'',expiresAt:'',targetStudyId:'',note:'',actions:['read']});
const safeBodyUrl=url=>/^https?:\/\//i.test(url)?url:'';

// The host supplies its current authenticated identity key; changing it remounts
// all reads, pending operations and private detail state.
export default function HubAssetCatalog({view='catalog',identityKey,readerId,studyId,assetId,version,entryId,copyId,hideHeading=false,onChanged}){
 if(!identityKey)return <section className="hub-asset-catalog"><p role="status">正在核对当前账号…</p></section>;
 return <HubAssetPanel key={[identityKey,view,studyId,assetId,version,entryId,copyId].join(':')} {...{view,identityKey,readerId,studyId,assetId,version,entryId,copyId,hideHeading,onChanged}}/>;
}

function SubmissionPicker({api,disabled,onPick}){
 const [state,setState]=useState({}),[filter,setFilter]=useState('');
 const seq=useRef(0);
 useEffect(()=>()=>{seq.current++;},[]);
 async function load(studyId=''){
  const n=++seq.current;
  setState(s=>({studies:studyId?s.studies:null,studyId,loading:true}));
  try{
   const {items}=studyId?await api.candidates(studyId):await api.targets();
   if(n!==seq.current)return;
   if(!studyId){
    setState({studies:items});
    if(items.length===1)void load(items[0].studyId);
   }else setState(s=>({...s,items,loading:false}));
  }catch(e){if(n===seq.current)setState({error:e.message});}
 }
 const studies=state.studies?.filter(x=>x.title.toLowerCase().includes(filter.trim().toLowerCase()));
 return <details className="hub-submit-picker" onToggle={event=>{
  if(event.currentTarget.open)void load();else{seq.current++;setState({});setFilter('');}
 }}>
  <summary>提交科研成果</summary>
  {state.error&&<p role="alert">{state.error} <Button onClick={()=>void load()}>重试</Button></p>}
  {state.studies?.length>1&&<div className="hub-asset-filters">
   {state.studies.length>8&&<label>搜索课题<input type="search" value={filter} onChange={e=>{setFilter(e.target.value);seq.current++;setState({studies:state.studies});}}/></label>}
   <label>选择课题<select value={state.studyId||''} disabled={disabled||state.loading} onChange={e=>void load(e.target.value)}>
    <option value="" disabled>请选择课题</option>{studies.map(x=><option key={x.studyId} value={x.studyId}>{x.title}</option>)}
   </select></label>
  </div>}
  {state.studies?.length>8&&!studies?.length&&<p role="status">没有匹配的课题，请更换关键词。</p>}
  {state.loading&&<p role="status">正在核对可提交成果…</p>}
  {state.items?.length>0&&<ul className="hub-asset-list">{state.items.map(x=><li key={x.assetId}><div>{x.title} · 资产第{x.version}版<p>{state.studies.find(y=>y.studyId===x.studyId)?.title}</p></div><Button disabled={disabled} onClick={event=>onPick(event,x)}>申请纳入Hub</Button></li>)}</ul>}
  {(state.studies?.length===0||state.items?.length===0)&&<p>当前没有可提交的本人已审核成果。</p>}
  <a href={HUB_ASSET_SUBMISSION_HREF}>查看已审核科研资产</a>
 </details>;
}
function HubAssetPanel({view,identityKey,readerId,studyId,assetId,version,entryId,copyId,hideHeading=false,onChanged}){
 const api=useMemo(()=>createHubAssetClient(),[]),storageKey='rh-hub-asset-operation:'+identityKey;
 const [masked,setMasked]=useState(false);
 const [list,setList]=useState(null),[selected,setSelected]=useState(null),[body,setBody]=useState(null),[candidate,setCandidate]=useState(null),[targets,setTargets]=useState(null);
 const [filter,setFilter]=useState({q:'',kind:'all',page:1}),[search,setSearch]=useState(''),[dialog,setDialog]=useState(null),[form,setForm]=useState(blank),[pending,setPending]=useState(null),[canRetry,setCanRetry]=useState(false);
 const [targetsLoading,setTargetsLoading]=useState(false),targetGeneration=useRef(0);
 const [copy,setCopy]=useState(null),[copyDraft,setCopyDraft]=useState('');
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const permissionRows=useRef(new Map());
 const copyGeneration=useRef(0),copyHead=useRef(null);
 const alive=useRef(true),generation=useRef(0),detailGeneration=useRef(0),writing=useRef(false),trigger=useRef(null),head=useRef(null),pendingRef=useRef(null);
 const copyDirty=!!copy&&copyDraft!==copy.target.contentMd;
 const blocked=busy||loading||!!pending;
 function fail(error){setError(error.message||'暂时无法读取成果，请稍后重试。');if([401,403].includes(error.status)){generation.current++;detailGeneration.current++;setLoading(false);setBusy(false);setList(null);setSelected(null);setBody(null);setCandidate(null);setTargets(null);setDialog(null);copyGeneration.current++;setCopy(null);setCopyDraft('');}}
 async function open(id){if(writing.current)return;const n=++detailGeneration.current;setBody(null);setSelected(null);setLoading(true);setError('');try{const value=await api.detail(id);if(alive.current&&n===detailGeneration.current){setSelected(value);entryRoute(id);requestAnimationFrame(()=>head.current?.focus());}}catch(e){if(alive.current&&n===detailGeneration.current)fail(e);}finally{if(alive.current&&n===detailGeneration.current)setLoading(false);}}
 async function load(resetSelection=false){const n=++generation.current;setLoading(true);setError('');setBody(null);try{
   const value=view==='review'?await api.reviews(filter):await api.list({...filter,view:view==='author'?'author':'catalog',...(view==='author'&&assetId&&version?{assetId,version}:{})});
   let source=null;
   if(view==='author'&&studyId&&assetId){const available=await api.candidates(studyId);source=available.items.find(item=>item.assetId===assetId&&item.version===version)||null;}
   if(!alive.current||n!==generation.current)return;
   setList(value);setCandidate(source);
   const current=resetSelection?null:(copy||copyId)?null:(location.pathname==='/pages/h01/'?new URLSearchParams(location.search).get('assetEntry'):selected?.id||entryId)||(view==='author'?value.items.find(item=>item.assetId===assetId&&item.version===version)?.id:null);
   if(current)await open(current);
  }catch(e){if(alive.current&&n===generation.current)fail(e);}finally{if(alive.current&&n===generation.current)setLoading(false);}}
 useEffect(()=>{alive.current=true;void load();return()=>{alive.current=false;generation.current++;detailGeneration.current++;copyGeneration.current++;};},[filter.q,filter.kind,filter.page]);
 useEffect(()=>{if(copyId)void openCopy(copyId,false);},[]);
 useEffect(()=>{try{const saved=JSON.parse(sessionStorage.getItem(storageKey));if(saved?.body?.requestKey){pendingRef.current=saved;setPending(saved);setNotice('正在核对上次操作…');void recover(saved);}}catch{/* The server still owns the authoritative receipt. */}},[]);
 useEffect(()=>{
  if(!selected||!body)return;
  const n=detailGeneration.current;
  return watchHubAssetReading({entry:selected,readerId,detail:api.detail,mask:setMasked,close:(latest,error)=>{
   if(!alive.current||n!==detailGeneration.current||writing.current)return;
   setBody(null);setMasked(false);setSelected(latest);
   setDialog(current=>current?.action==='discard_copy'?current:null);
   if(error){
    if(error.status===404)setList(null);
    fail(error);return;
   }
   setNotice(latest.capabilities.canRead?'成果资料已变化，请重新打开正文。':'当前阅读授权已失效，正文已隐藏。');
  }});
 },[body,selected,readerId]);
 useEffect(()=>{if(body||busy||loading)return;const refresh=()=>{if(document.visibilityState==='visible'&&!dialog&&!writing.current&&!pendingRef.current){if(copy)void openCopy(copy.target.id,false,copyDirty,false);else void load();}};window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',refresh);return()=>{window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh);};},[filter,selected?.id,copy?.target.id,copyDirty,body,busy,loading,dialog]);
 useEffect(()=>{const stop=e=>{if(pending||dialog||copyDirty){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',stop);return()=>window.removeEventListener('beforeunload',stop);},[pending,dialog,copyDirty]);
 function remember(op){pendingRef.current=op;setPending(op);try{sessionStorage.setItem(storageKey,JSON.stringify(op));}catch{setNotice('请在本页核对操作结果后再离开。');}}
 function clearPending(){pendingRef.current=null;setPending(null);setCanRetry(false);try{sessionStorage.removeItem(storageKey);}catch{}}
 async function completed(op,value){clearPending();setDialog(null);setBody(null);if(value.unavailable){detailGeneration.current++;copyGeneration.current++;setSelected(null);setCopy(null);setCopyDraft('');setNotice('原操作已完成，当前成果或草稿已不可访问。');onChanged?.({action:op.action,unavailable:true});entryRoute(null);copyRoute(null);await load(true);return;}if(op.action==='save_copy'){setCopy(value);setCopyDraft(value.target.contentMd);setNotice(value.target.version>value.receipt.revision?'原保存已完成，当前显示后续保存的最新版本。':'草稿已保存。');onChanged?.({action:op.action,...value});return;}setForm(blank());setSelected(value.entry);setNotice(success[op.action]);onChanged?.({action:op.action,...value});await load();if(op.action==='copy')await openCopy(value.result.targetArtifactId);}
 async function refreshPermission(op){
  if(!op.id||!op.requestId)return;
  const n=++detailGeneration.current;
  setBody(null);setDialog(null);setSelected(null);setLoading(true);setError('');
  try{
   const latest=await api.detail(op.id);
   if(!alive.current||n!==detailGeneration.current)return;
   setSelected(latest);
   const request=latest.usageRequests.find(r=>r.id===op.requestId);
   const label={approved:'已同意',revoked:'授权已撤回',pending:'待处理',rejected:'已拒绝'}[request?.status];
   setNotice(label?'申请已更新，当前为“'+label+'”。请核对后再决定是否操作。':'原申请当前不可查看，请核对权限。');
   requestAnimationFrame(()=>{if(alive.current&&n===detailGeneration.current)(permissionRows.current.get(op.requestId)??head.current)?.focus();});
  }catch(e){if(alive.current&&n===detailGeneration.current)fail(e);}
  finally{if(alive.current&&n===detailGeneration.current)setLoading(false);}
 }
 async function execute(op){
  if(writing.current)return;
  setBody(null);writing.current=true;setBusy(true);setError('');setCanRetry(false);setNotice('');remember(op);
  try{
   const value=await api.mutate(op);
   if(alive.current){writing.current=false;await completed(op,value);}
  }catch(e){
   if(!alive.current)return;
   if(e.unknown){
    writing.current=false;setNotice('正在核对原操作，不会重复提交。');await recover(op);
   }else{
    clearPending();
    if(e.status===409&&op.requestId)await refreshPermission(op);
    else fail(e);
   }
  }finally{writing.current=false;if(alive.current)setBusy(false);}
 }
 async function recover(op=pending){
  if(!op||writing.current)return;
  writing.current=true;setBusy(true);setError('');setCanRetry(false);
  try{
   const value=await api.operation(op);
   if(!alive.current||pendingRef.current!==op)return;
   if(value.state==='committed'){writing.current=false;await completed(op,value.result);}
   else{setCanRetry(true);setNotice('尚未查到原操作提交结果。请核对后再重试原操作。');}
  }catch(e){if(alive.current){setNotice('原操作结果待核对，未自动重试。');fail(e);}}
  finally{writing.current=false;if(alive.current)setBusy(false);}
 }
 async function checkSubmission(event,source){
  if(blocked||writing.current||copyDirty)return;
  const currentTarget=event.currentTarget;
  const n=++generation.current;
  setLoading(true);setError('');setNotice('');
  try{
   const value=await api.list({view:'author',assetId:source.assetId,version:source.version});
   if(!alive.current||n!==generation.current)return;
   const existing=value.items.find(item=>item.assetId===source.assetId&&item.version===source.version&&['approved','pending'].includes(item.status));
   if(existing){
    setNotice(existing.status==='approved'?'这个版本已纳入领域，无需重复提交。':'这个版本已提交，正在等待审核。');
    await open(existing.id);return;
   }
   await begin('submit',{currentTarget},null,source);
  }catch(e){if(alive.current&&n===generation.current)fail(e);}
  finally{if(alive.current&&n===generation.current)setLoading(false);}
 }
 async function begin(action,event,request,picked){if(blocked)return;if(copyDirty){setError('请先保存或关闭当前草稿，再进行其他成果操作。');return;}trigger.current=event.currentTarget;setError('');setForm({...blank(),title:picked?.title||candidate?.title||selected?.title||'',summary:picked?.summary||candidate?.summary||'',actions:request?.actions||['read']});setDialog({action,request,picked,revision:selected?.revision});
  if(['copy','cite'].includes(action))await loadTargets();
 }
 async function loadTargets(){const n=++targetGeneration.current;setTargets(null);setTargetsLoading(true);setForm(f=>({...f,targetStudyId:''}));try{const value=await api.targets();if(alive.current&&n===targetGeneration.current){setTargets(value.items);if(value.items.length===1)setForm(f=>({...f,targetStudyId:value.items[0].studyId}));}}catch(e){if(alive.current&&n===targetGeneration.current)fail(e);}finally{if(alive.current&&n===targetGeneration.current)setTargetsLoading(false);}}
 function submit(decision){if(blocked||!dialog||!targetReady)return;
  if(dialog.request&&dialog.revision!==selected?.revision){void refreshPermission({id:selected?.id,requestId:dialog.request.id});return;}const action=dialog.action,body={requestKey:crypto.randomUUID(),expectedRevision:action==='submit'?0:selected.revision};
  if(action==='submit')Object.assign(body,{studyId:dialog.picked?.studyId??studyId,assetId:dialog.picked?.assetId??assetId,version:dialog.picked?.version??version,title:form.title.trim(),summary:form.summary.trim(),rightsEvidence:form.rightsEvidence.trim(),expiresAt:form.expiresAt?new Date(form.expiresAt+'T23:59:59+08:00').toISOString():null});
  if(action==='request_usage')Object.assign(body,{actions:form.actions,reason:form.reason.trim()});
  if(action==='decide')Object.assign(body,{decision,...(decision==='rejected'?{reason:form.reason.trim()}:{})});
  if(action==='decide_usage')Object.assign(body,{decision,actions:decision==='rejected'?dialog.request.actions:form.actions,reason:decision==='approved'?'同意本申请列明的用途。':form.reason.trim(),expiresAt:form.expiresAt?new Date(form.expiresAt+'T23:59:59+08:00').toISOString():null});
  if(['withdraw','revoke_usage'].includes(action))body.reason=form.reason.trim();
  if(action==='copy')Object.assign(body,{targetStudyId:form.targetStudyId,title:form.title.trim()});
  if(action==='cite')Object.assign(body,{targetStudyId:form.targetStudyId,...(form.note.trim()?{note:form.note.trim()}:{})});
  const missing=action==='submit'&&(!body.title||!body.summary||!body.rightsEvidence)||['request_usage','withdraw','revoke_usage'].includes(action)&&!body.reason||['decide','decide_usage'].includes(action)&&decision==='rejected'&&!body.reason||['request_usage','decide_usage'].includes(action)&&!body.actions.length||['copy','cite'].includes(action)&&!body.targetStudyId||action==='copy'&&!body.title;
  if(missing){setError('请补齐本次操作所需的信息。');return;}void execute({action,id:action==='submit'?null:selected.id,...(action!=='submit'?{sourceVersion:selected.version}:{}),...(dialog.request?{requestId:dialog.request.id}:{}),body});
 }
 async function readBody(){if(!selected||blocked)return;const n=++detailGeneration.current;setBusy(true);setError('');try{const value=await api.body(selected.id,{version:selected.version,expectedRevision:selected.revision});if(alive.current&&n===detailGeneration.current){
   if(!(readingDeadline(selected,readerId)>Date.now()))throw Error('阅读授权已到期或无法核实，请重新核对。');
   setMasked(document.visibilityState!=='visible');setBody(value);
  }}catch(e){if(alive.current&&n===detailGeneration.current){setBody(null);fail(e);}}finally{if(alive.current&&n===detailGeneration.current)setBusy(false);}}

 function entryRoute(id){if(location.pathname!=='/pages/h01/')return;const url=new URL(location.href);if(id)url.searchParams.set('assetEntry',id);else url.searchParams.delete('assetEntry');window.history.replaceState(null,'',url.pathname+url.search+url.hash);}
 function copyHref(id){const q=new URLSearchParams({hubKey:'lingshu-xinyu',section:'assets',copyId:id});return '/pages/h01/?'+q;}
 function copyRoute(id){if(location.pathname!=='/pages/h01/')return;const url=new URL(location.href);if(id)url.searchParams.set('copyId',id);else url.searchParams.delete('copyId');window.history.replaceState(null,'',url.pathname+url.search+url.hash);}
 async function openCopy(id,route=true,preserveDraft=false,focus=true){if(writing.current||pendingRef.current)return;if(copyDirty&&!preserveDraft){setError('请先保存或关闭当前草稿。');return;}const n=++copyGeneration.current;setBusy(true);setError('');try{const value=await api.copyDetail(id);if(alive.current&&n===copyGeneration.current){setCopy(value);if(!preserveDraft){setCopyDraft(value.target.contentMd);if(focus)requestAnimationFrame(()=>{copyHead.current?.focus();copyHead.current?.scrollIntoView({block:'start'});});}else if(focus||value.target.version!==copy?.target.version)setNotice('已读取最新保存版本；本地修改仍保留，请核对后再保存。');if(route)copyRoute(id);}}catch(e){if(alive.current&&n===copyGeneration.current)fail(e);}finally{if(alive.current)setBusy(false);}}
 function closeCopy(force=false){if(blocked)return;if(copyDirty&&!force){trigger.current=document.activeElement;setDialog({action:'discard_copy'});return;}setDialog(null);setCopy(null);setCopyDraft('');copyRoute(null);}
 function saveCopy(){if(!copy||blocked||!copyDirty)return;if(new TextEncoder().encode(copyDraft).length>131072){setError('正文超过128 KiB，本地修改仍保留，请分段整理后再保存。');return;}void execute({action:'save_copy',id:copy.target.id,body:{requestKey:crypto.randomUUID(),expectedVersion:copy.target.version,contentMd:copyDraft}});}
 const change=(key,value)=>setForm(f=>({...f,[key]:value}));
 const shown=view==='author'?list?.items.filter(item=>item.assetId===assetId&&item.version===version):list?.items;
 const cap=selected?.capabilities||{};
 const targetReady=!['copy','cite'].includes(dialog?.action)||!targetsLoading&&!!targets?.some(t=>t.studyId===form.targetStudyId);
 const dialogAllowed=!dialog?true:dialog.action==='submit'?!!(dialog.picked??candidate):!!selected&&!!cap[({decide:'canReview',withdraw:'canWithdraw',request_usage:'canRequest',decide_usage:'canDecideUsage',copy:'canCopy',cite:'canCite',revoke_usage:'canDecideUsage'})[dialog.action]];
 return <section className="hub-asset-catalog" aria-busy={busy||loading}>
  {!hideHeading&&<div className="hub-asset-heading"><div><h2 ref={head} tabIndex={-1}>{view==='review'?'成果纳入审核':view==='author'?'成果进入Hub':'Hub科研成果'}</h2><p>{view==='review'?'核对固定版本、展示资料和来源依据。':view==='author'?'经审核后，仅向Hub内部成员展示获准的成果资料。':'发现获准成果，按用途申请阅读、引用或复制。'}</p></div>{view==='author'&&candidate&&!shown?.some(item=>['pending','approved'].includes(item.status))&&<Button primary disabled={blocked} onClick={event=>void begin('submit',event)}>申请纳入Hub</Button>}</div>}
  {view==='catalog'&&!copy&&!body&&<SubmissionPicker api={api} disabled={blocked||copyDirty} onPick={checkSubmission}/>}
  {error&&<div><p className="hub-asset-error"  role="alert">{error}</p>{!pending&&<Button disabled={busy} onClick={()=>void load()}>重新核对</Button>}</div>}{notice&&<p role="status">{notice}</p>}
  {pending&&<div className="hub-asset-pending"><p>操作结果尚待核对，暂不提交其他操作。</p><Button loading={busy} onClick={()=>void recover()}>核对操作结果</Button>{canRetry&&<Button disabled={busy} onClick={()=>void execute(pending)}>重试原操作</Button>}</div>}
  {view!=='author'&&<form className="hub-asset-filters" onSubmit={event=>{event.preventDefault();if(!blocked){setSelected(null);setBody(null);setFilter(f=>({...f,q:search.trim(),page:1}));}}}><label>搜索成果<input type="search" maxLength={200} value={search} disabled={blocked} onChange={e=>setSearch(e.target.value)} placeholder="搜索题名或摘要"/></label><label>类型<select value={filter.kind} disabled={blocked} onChange={e=>{setSelected(null);setBody(null);setFilter(f=>({...f,kind:e.target.value,page:1}));}}>{Object.entries(kinds).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><Button primary type="submit" disabled={blocked}>搜索</Button></form>}
  {loading&&<p role="status">正在读取成果…</p>}
  {!loading&&!list&&<Button disabled={busy} onClick={()=>void load()}>重新读取</Button>}
  {list&&<><p className="hub-asset-meta">{view==='author'?shown.length:list.total} 项成果</p><ul className="hub-asset-list">{shown?.map(item=><li key={item.id}><div><span className="hub-asset-meta">{kinds[item.kind]||item.kind} · 固定版本 v{item.version} · {states[item.status]}</span><h3><button className="hub-asset-title" disabled={blocked} onClick={()=>void open(item.id)}>{item.title}</button></h3><p>{item.summary}</p><p className="hub-asset-meta">贡献者：{item.owner.displayName||'未填写姓名'} · {day(item.expiresAt)}</p></div><Button disabled={blocked} onClick={()=>void open(item.id)}>查看成果</Button></li>)}</ul>{!shown?.length&&<p>{view==='review'?'暂无待处理的成果申请。':view==='author'?'此固定版本尚未纳入Hub。':filter.q||filter.kind!=='all'?'没有符合筛选条件的已纳入成果。':'暂无审核纳入本领域的科研成果。可从本人已审核资产详情申请纳入，管理员通过后在此展示。'}</p>}{view!=='author'&&list.total>20&&<div className="hub-asset-pagination"><Button disabled={blocked||filter.page===1} onClick={()=>setFilter(f=>({...f,page:f.page-1}))}>上一页</Button><span>第 {filter.page} 页</span><Button disabled={blocked||filter.page*20>=list.total} onClick={()=>setFilter(f=>({...f,page:f.page+1}))}>下一页</Button></div>}</>}
  {selected&&<article className="hub-asset-detail"><Button disabled={blocked} onClick={()=>{setSelected(null);setBody(null);entryRoute(null);}}>返回成果列表</Button><h3 ref={hideHeading?head:undefined} tabIndex={-1}>{selected.title}</h3><p className="hub-asset-meta">贡献者：{selected.owner.displayName||'未填写姓名'}</p><p className="hub-asset-meta">固定版本 v{selected.version} · {states[selected.status]} · {day(selected.expiresAt)}</p><p>{selected.summary}</p>{selected.rightsEvidence&&<p>来源与允许用途依据：{selected.rightsEvidence}</p>}{selected.sourceStatus!=='current'&&<p role="status">原成果当前不可交付，请联系作者核对。</p>}
   <div className="hub-asset-actions">{cap.canRead&&!body&&<Button primary={!cap.canReview} disabled={blocked} onClick={()=>void readBody()}>查看正文</Button>}{cap.canRequest&&<Button primary={!cap.canRead} disabled={blocked} onClick={e=>void begin('request_usage',e)}>申请使用</Button>}{cap.canCopy&&<Button disabled={blocked} onClick={e=>void begin('copy',e)}>复制到我的课题</Button>}{cap.canCite&&<Button disabled={blocked} onClick={e=>void begin('cite',e)}>引用到我的课题</Button>}{cap.canReview&&<><Button primary disabled={blocked} onClick={e=>void begin('decide',e)}>审核纳入</Button></>}{cap.canWithdraw&&<Button disabled={blocked} onClick={e=>void begin('withdraw',e)}>移出Hub</Button>}</div>
   {body&&masked&&<p role="status">正在核对阅读授权…</p>}
   {body&&!masked&&<div className="hub-asset-reading"><ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml allowedElements={['p','h1','h2','h3','h4','ul','ol','li','strong','em','blockquote','code','pre','table','thead','tbody','tr','th','td','a','br','hr']} urlTransform={safeBodyUrl}>{body.contentMd}</ReactMarkdown></div>}
   {selected.copies?.length>0&&<section><h3>我已复制的草稿</h3>{selected.copies.map(item=><div key={item.targetArtifactId}><Button disabled={blocked} onClick={()=>void openCopy(item.targetArtifactId)}>打开我的草稿</Button><a href={copyHref(item.targetArtifactId)}>草稿直达链接</a></div>)}</section>}
   {selected.usageRequests.length>0&&<section className="hub-asset-requests"><h3>使用申请</h3>{selected.usageRequests.map(request=><div key={request.id} tabIndex={-1} ref={el=>{if(el)permissionRows.current.set(request.id,el);else permissionRows.current.delete(request.id);}}><p>{request.actor?.displayName||request.actorName||'使用者申请'} · {request.actions.map(a=>actions[a]).join('、')} · {request.status==='pending'?'待处理':request.status==='approved'?'已同意':request.status==='revoked'?'授权已撤回':'已拒绝'}</p><p>{request.reason}</p>{cap.canDecideUsage&&request.status==='pending'&&<Button disabled={blocked} onClick={e=>void begin('decide_usage',e,request)}>处理使用申请</Button>}{cap.canDecideUsage&&request.status==='approved'&&<Button disabled={blocked} onClick={e=>void begin('revoke_usage',e,request)}>撤回授权</Button>}</div>)}</section>}
  </article>}
  {copy&&<section className="hub-asset-copy"><div className="hub-asset-heading"><div><h3 ref={copyHead} tabIndex={-1}>{copy.target.title}</h3><p className="hub-asset-meta">我的私有草稿 · v{copy.target.version}</p></div><Button disabled={blocked} onClick={()=>closeCopy()}>关闭草稿</Button></div>{copy.sourceStatus==='unavailable'&&<p role="status">原成果当前已不可用，已保存的草稿和来源历史仍保留；编辑权限以当前课题为准。</p>}<p className="hub-asset-meta">复制自固定来源版本 v{copy.source.version}</p><a href={copyHref(copy.target.id)}>草稿直达链接</a><label>草稿正文<textarea className="hub-asset-copy-editor" aria-label="草稿正文" maxLength={131072} value={copyDraft} disabled={blocked} onChange={e=>setCopyDraft(e.target.value)}/></label><div className="hub-asset-actions"><Button primary disabled={blocked||!copyDirty} onClick={saveCopy}>保存草稿</Button>{error&&!pending&&<Button disabled={busy||loading} onClick={()=>void openCopy(copy.target.id,true,true)}>读取最新保存版本</Button>}</div><details><summary>查看当前已保存正文</summary><div className="hub-asset-reading"><ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml allowedElements={['p','h1','h2','h3','ul','ol','li','strong','em','blockquote','code','pre','table','thead','tbody','tr','th','td','a','br']} urlTransform={safeBodyUrl}>{copy.target.contentMd}</ReactMarkdown></div></details></section>}
  {dialog?.action==='discard_copy'&&<ConfirmDialog title="放弃本地修改？" confirmLabel="放弃修改" danger returnFocus={trigger.current} onCancel={()=>setDialog(null)} onConfirm={()=>closeCopy(true)}><p>仅放弃尚未保存的修改，已保存的草稿和来源历史仍保留。</p></ConfirmDialog>}
  {dialog&&dialog.action!=='discard_copy'&&<ConfirmDialog title={({submit:'申请纳入Hub',decide:'审核纳入Hub',withdraw:'移出Hub',request_usage:'申请使用成果',decide_usage:'处理使用申请',copy:'复制到我的课题',cite:'引用到我的课题',revoke_usage:'撤回使用授权'})[dialog.action]} confirmLabel={['decide','decide_usage'].includes(dialog.action)?'同意':'提交'} danger={['withdraw','revoke_usage'].includes(dialog.action)} busy={busy} confirmDisabled={!!pending||loading||!dialogAllowed||!targetReady} cancelLabel={pending?'关闭':'取消'} returnFocus={trigger.current} fallbackFocus={head.current} onCancel={()=>{targetGeneration.current++;setDialog(null);setError('');}} onConfirm={()=>submit(['decide','decide_usage'].includes(dialog.action)?'approved':undefined)}>
   <p>{dialog.action==='submit'?'仅展示本次填写的资料；正文与复用须按用途另行授权。':dialog.action==='revoke_usage'?'撤回后停止该使用者后续阅读、引用和复制；既有研究历史仍保留。':dialog.action==='withdraw'?'移出后停止新的目录展示与交付，既有研究历史仍保留。':selected?.title}</p>
   {['submit','copy'].includes(dialog.action)&&<label>题名<input value={form.title} maxLength={160} disabled={blocked} onChange={e=>change('title',e.target.value)}/></label>}
   {dialog.action==='submit'&&<><label>展示摘要<textarea value={form.summary} maxLength={2000} disabled={blocked} onChange={e=>change('summary',e.target.value)}/></label><label>来源与允许纳入依据<textarea value={form.rightsEvidence} maxLength={4000} disabled={blocked} onChange={e=>change('rightsEvidence',e.target.value)}/></label></>}
   {['request_usage','decide_usage'].includes(dialog.action)&&<fieldset disabled={blocked}><legend>使用范围</legend>{Object.entries(actions).filter(([key])=>dialog.action!=='decide_usage'||dialog.request.actions.includes(key)).map(([key,label])=><label className="hub-asset-check" key={key}><input type="checkbox" checked={form.actions.includes(key)} onChange={e=>change('actions',e.target.checked?[...form.actions,key]:form.actions.filter(a=>a!==key))}/>{label}</label>)}</fieldset>}
   {['copy','cite'].includes(dialog.action)&&<label>目标课题<select value={form.targetStudyId} disabled={blocked||!targets?.length} onChange={e=>change('targetStudyId',e.target.value)}><option value="">{targetsLoading?'正在读取可用课题…':'请选择可创建草稿的课题'}</option>{targets?.map(target=><option key={target.studyId} value={target.studyId}>{target.title}</option>)}</select>{targetsLoading&&<span role="status">正在读取可用课题…</span>}{targets?.length===0&&<span>当前没有可用于此操作的课题。</span>}{!targetsLoading&&targets===null&&<Button disabled={busy||!!pending} onClick={()=>void loadTargets()}>重新读取课题</Button>}</label>}
   {['withdraw','revoke_usage','request_usage','decide','decide_usage'].includes(dialog.action)&&<label>{['decide','decide_usage'].includes(dialog.action)?'退回／拒绝原因（拒绝时必填）':'原因／用途'}<textarea value={form.reason} maxLength={2000} disabled={blocked} onChange={e=>change('reason',e.target.value)}/></label>}
   {['submit','decide_usage'].includes(dialog.action)&&<label>有效期（选填）<input type="date" value={form.expiresAt} disabled={blocked} onChange={e=>change('expiresAt',e.target.value)}/></label>}
   {dialog.action==='cite'&&<label>引用说明（选填）<textarea value={form.note} maxLength={2000} disabled={blocked} onChange={e=>change('note',e.target.value)}/></label>}
   {pending&&<div><p>{notice||'请先核对原操作结果。'}</p><Button loading={busy} onClick={()=>void recover()}>核对操作结果</Button>{canRetry&&<Button disabled={busy} onClick={()=>void execute(pending)}>重试原操作</Button>}</div>}{error&&<div><p role="alert" className="hub-asset-error">{error}</p>{selected&&!pending&&<Button disabled={busy||loading} onClick={()=>void open(selected.id)}>读取最新版本</Button>}</div>}{['decide','decide_usage'].includes(dialog.action)&&<Button danger disabled={blocked} onClick={()=>submit('rejected')}>拒绝本申请</Button>}
  </ConfirmDialog>}
 </section>;
}
