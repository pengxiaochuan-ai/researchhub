import FeatureAssignment from './FeatureAssignment.jsx';
import FeatureSetup from './FeatureSetup.jsx';
import {getFeatureSetup,hasPair,pairIssues,withFeatureSetup} from '../../src/analysis-readiness.js';
import {missingVisitField,windowSource,fillMissingWindows,manualVisit} from '../../src/formal-preparation-fill.js';
import {TextReuse,VisitSchedule,VisitSummary,StatisticsFill,PrepLinks,PrepJump} from './PreparationFill.jsx';
import {ScoreOutcomes,ScoreMapping,scoreSelection} from './ScoreOutcomes.jsx';
import {watchPreparation} from '../../src/watch-preparation.js';
import {createProtocolTemplateSession} from '../../src/protocol-template-session.js';
import {captureModes} from '../../src/questionnaire-h5-session.js';
import {protocolStatusLabel} from '../../src/execution-release-session.js';
import ExecutionRelease from './ExecutionRelease.jsx';
import VisitInstruments,{AssignedVersions,InstrumentPreview} from './VisitInstruments.jsx';
import {FormPreview,CaptureModeField} from './CaptureFields.jsx';
import {AnalysisSetup} from './AnalysisSetup.jsx';
import React,{useEffect,useRef,useState} from 'react';
import {Button,Card} from './Components.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import {formalStatusHint,formalPendingTarget,newProtocolDraft,protocolLengthIssue,readFormalRoute,formalUrl,formalBackHref,createFormalClient,makeFormalMutation,selectFormalProtocol,formalExpectedRevision,describeOutcomeMapping} from '../../src/formal-preparation-session.js';
import {getPlatformUser} from '../../src/platform-user.js';
import './research-execution-preparation.css';
import {pageRoutes} from '../../src/platform-navigation.js';
import {buildPageRoute,readContext} from '../../src/route-context.js';
function originalPurpose(r){
 if(r.kind!=='modality_file'||r.config?.sourceKind!=='raw')return '';
 return ({baseline:'配对基线 · 需归档和采集质控',followup:'配对复测 · 需归档和采集质控'})[r.config.pairRole]??'需归档原件';
}
const serialize=x=>JSON.stringify(x);
const display=x=>x==null?'待确认':String(x);
export default function FormalPreparation({pageId}){
 let route,errorRoute;try{route=readFormalRoute(pageId,location.search);}catch(e){errorRoute=e.message;}
 const [unavailable,setUnavailable]=useState('');
 const [latest,setLatest]=useState(null),[verified,setVerified]=useState(false);
 const [data,setData]=useState(null),[draft,setDraft]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(errorRoute||''),[notice,setNotice]=useState(''),[restricted,setRestricted]=useState(false),[unknown,setUnknown]=useState(false),[leave,setLeave]=useState(null);
 const externalDirty=useRef(false),actorVersion=useRef(null),editEpoch=useRef(0),templateRequest=useRef(null),templateOperation=useRef(null),templateClient=useRef(null),templates=useRef(null);
 const [templateView,setTemplateView]=useState({items:null,preview:null,search:'',nextCursor:null,busy:false,error:'',missing:false,pending:false,created:null});
 if(!templates.current){templateClient.current=createFormalClient();templates.current=createProtocolTemplateSession({request:(...args)=>templateClient.current.request(...args)});}
 function resetTemplates(){templateRequest.current=null;templateOperation.current=null;templates.current.setContext(null);templateClient.current.invalidate();setTemplateView({items:null,preview:null,search:'',nextCursor:null,busy:false,error:'',missing:false,pending:false,created:null});}

 const identityId=useRef(null),actor=useRef(null),reading=useRef(null),restored=useRef(false),seq=useRef(0),base=useRef(''),dirty=useRef(false),draftRef=useRef(null),write=useRef(null),root=useRef(null);
 const client=useRef(null),mutation=useRef(null);if(!client.current){client.current=createFormalClient({onAccessLost:e=>{setUnavailable('');resetTemplates();seq.current++;if(mutation.current?.pending())mutation.current.clear();else if(identityId.current&&route?.studyId)try{sessionStorage.removeItem('rh-formal-pending:'+identityId.current+':'+route.studyId);}catch{}dirty.current=false;draftRef.current=null;setDraft(null);setData(null);setLatest(null);setBusy(false);setVerified(false);setRestricted(true);setUnknown(false);setError(e.message);if(e.status===401)window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));}});mutation.current=makeFormalMutation(client.current.request,()=>crypto.randomUUID(),value=>{if(!identityId.current||!route?.studyId)throw Error('无法确认登录身份，不能保存。');const k='rh-formal-pending:'+identityId.current+':'+route.studyId;try{if(value)sessionStorage.setItem(k,JSON.stringify(value));else sessionStorage.removeItem(k);}catch{if(value)throw Error('无法保留本次保存记录，请检查浏览器存储后重试。');}});}
 const creating=useRef(null);
 const savedFocus=useRef(null);
 useEffect(()=>{
  if(!busy&&savedFocus.current&&draft?.id===savedFocus.current&&!dirty.current){
   savedFocus.current=null;
   const next=document.getElementById('prep-save');
   next?.focus({preventScroll:true});next?.scrollIntoView({block:'start'});
  }
 },[busy,draft]);
 // Keep the editor, release panel and save endpoint on the very same version.
 const protocol=draft?.id?data?.protocols?.find(p=>p.id===draft.id)??null:null;
 const path=route?'/research-studies/'+encodeURIComponent(route.studyId):'';
 function setValue(value){draftRef.current=value;setDraft(value);dirty.current=serialize(value)!==base.current;}

 async function load(force=false,probe=false){
  if(!route||write.current||reading.current||!actor.current)return;
  const token=++seq.current,readToken=Symbol('read'),actorId=actor.current,version=actorVersion.current;reading.current=readToken;
  if(!probe){setBusy(true);setError('');}
  try{
   const result=await client.current.request(path+'/configuration');if(token!==seq.current||actor.current!==actorId)return;
   const user=result.viewer;if(!user)throw Error('无法确认配置对应的登录身份。');
   if(user.accountId!==actorId||user.authVersion!==version){resetTemplates();seq.current++;if(mutation.current.pending())mutation.current.clear();else try{sessionStorage.removeItem('rh-formal-pending:'+actorId+':'+route.studyId);}catch{}identityId.current=null;actor.current=null;restored.current=false;dirty.current=false;draftRef.current=null;setDraft(null);setData(null);setLatest(null);setUnknown(false);client.current.invalidate();setBusy(false);setVerified(false);setRestricted(true);setError('登录状态已变化，请重新核对权限。');window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));return;}
   identityId.current=actorId;setUnavailable('');
   const canRestore=pageId==='s11'&&!restored.current&&result.capabilities?.canConfigure===true;
   const key='rh-formal-pending:'+actorId+':'+route.studyId;
   let pending;
   if(canRestore)try{pending=JSON.parse(sessionStorage.getItem(key)||'null');}catch{}
   const recovery=formalPendingTarget(pending,route,result.protocols);
   const keep=!force&&(dirty.current||externalDirty.current||mutation.current.pending());
   const fresh=creating.current;
   if(fresh&&(fresh.studyId!==route.studyId||fresh.actorId!==actorId||fresh.version!==version||route.protocolId||!result.capabilities?.canConfigure))creating.current=null;
   const selection=recovery??(keep?{pinnedId:draftRef.current?.id,newDraft:!draftRef.current?.id}:{newDraft:!!creating.current});
   const {protocol:p,missing}=selectFormalProtocol(result.protocols,route.protocolId,selection);
   templates.current.setContext({accountId:actorId,authVersion:version,studyId:route.studyId,url:location.pathname+location.search,canConfigure:result.capabilities?.canConfigure===true});
   if(result.capabilities?.canConfigure!==true){templateRequest.current=null;setTemplateView(old=>({...old,items:null,preview:null,pending:false,busy:false,missing:false,error:''}));}
   else setTemplateView(old=>({...old,pending:Boolean(templates.current.pending())}));
   setRestricted(false);setVerified(true);setData(result);
   if(result.capabilities?.canConfigure!==true){
    if(mutation.current.pending())mutation.current.clear();else try{sessionStorage.removeItem('rh-formal-pending:'+actorId+':'+route.studyId);}catch{}
    setUnknown(false);if(dirty.current)setNotice('当前账号已无编辑权限；输入保留供核对，不能保存。');
   }
   if(missing){setDraft(null);draftRef.current=null;dirty.current=false;setError('方案不存在或当前不可查看。');return;}
   if(force||!dirty.current&&!mutation.current.pending()){
    if(force)setLatest(null);const d=structuredClone(p??newProtocolDraft(result,route));base.current=serialize(d);setValue(d);
    if(canRestore){
     restored.current=true;
     if(recovery){
      mutation.current.restore(pending);const b=pending.body;setValue({...d,...(pending.method==='PUT'?{revision:b.expectedRevision}:{}),title:b.title,purpose:b.purpose,primaryOutcomes:b.primaryOutcomes,secondaryOutcomes:b.secondaryOutcomes,methodsSummary:b.methodsSummary,populationSummary:b.populationSummary,statisticsSummary:b.statisticsSummary,visitPlans:b.visitPlans});setUnknown(true);setError('上次保存结果尚未确认，请核对结果。');
     }else if(pending&&!formalPendingTarget(pending,{studyId:route.studyId},result.protocols)){try{sessionStorage.removeItem(key);}catch{}}
    }
   }else if(result.capabilities?.canConfigure===true&&p&&p.revision!==draftRef.current?.revision)setNotice('方案已有更新；当前输入和原保存基准保留，请核对后继续。');
  }catch(e){if(token===seq.current){setVerified(false);setUnavailable('configuration');}}
  finally{if(reading.current===readToken)reading.current=null;if(token===seq.current&&!probe)setBusy(false);}
 }

 useEffect(()=>{const unload=e=>{if(dirty.current||externalDirty.current||write.current||mutation.current.pending()||templates.current.pending()){e.preventDefault();e.returnValue='';}};const navigateCapture=e=>{if(e.defaultPrevented||!(dirty.current||externalDirty.current||write.current||mutation.current.pending()||templates.current.pending())||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;const link=e.target.closest?.('a[href],button[data-page],.qiyan-context-breadcrumb button,.qiyan-header-brand');if(!link||link.target==='_blank')return;let href=link.href;if(link.dataset.page)href=buildPageRoute(pageRoutes,link.dataset.page,readContext(location.search));else if(link.closest('.qiyan-context-breadcrumb'))href=link.textContent==='管理与治理'&&(route.governance||route.reviewList)?formalBackHref(route):link.textContent==='研究概览'?'/pages/s01/?'+new URLSearchParams({researchStudy:'1',studyId:route.studyId}):link.textContent==='我的课题'?'/pages/q02/?researchProjects=1':'/pages/p01/';else if(link.matches('.qiyan-header-brand'))href='/pages/p00/';if(!href)return;const u=new URL(href,location.href);if(u.href===location.href)return;e.preventDefault();e.stopPropagation();setLeave({url:u.href,trigger:link});};document.addEventListener('click',navigateCapture,true);const identity=e=>{const u=e.detail??getPlatformUser(),next=u.authenticated===true&&u.id?u.id:null,nextVersion=Number.isSafeInteger(u.authVersion)&&u.authVersion>=0?u.authVersion:null;if(!next&&u.status==='unavailable'){setUnavailable('identity');return;}
 if(next===actor.current&&nextVersion===actorVersion.current)return;
 setUnavailable('');resetTemplates();const previous=identityId.current??actor.current;seq.current++;reading.current=null;write.current=null;if(mutation.current.pending())mutation.current.clear();else if(previous)try{sessionStorage.removeItem('rh-formal-pending:'+previous+':'+route.studyId);}catch{}identityId.current=null;actor.current=next;actorVersion.current=nextVersion;restored.current=false;dirty.current=false;draftRef.current=null;base.current='';setDraft(null);setData(null);setLatest(null);setUnknown(false);client.current.invalidate();setRestricted(!next);setVerified(false);setBusy(false);setError(next?'':'请登录后继续。');if(next&&nextVersion!==null)void load(true);};window.addEventListener('qiyan:user-change',identity);identity({detail:getPlatformUser()});const stop=watchPreparation(()=>{if(actor.current)void load(false,true);else if(getPlatformUser().status==='unavailable')window.dispatchEvent(new Event('qiyan:auth-refresh'));});window.addEventListener('beforeunload',unload);return()=>{templateRequest.current=null;templateOperation.current=null;templates.current.invalidate();templateClient.current.invalidate();seq.current++;reading.current=null;write.current=null;identityId.current=null;actor.current=null;restored.current=false;client.current.invalidate();stop();window.removeEventListener('qiyan:user-change',identity);document.removeEventListener('click',navigateCapture,true);window.removeEventListener('beforeunload',unload);};},[route?.studyId,route?.protocolId]);
 function navigate(url,event){if(dirty.current||externalDirty.current||write.current||mutation.current.pending()||templates.current.pending()){setLeave({url,trigger:event.currentTarget});return;}location.assign(url);}
 function change(fn){editEpoch.current++;const d=structuredClone(draftRef.current);fn(d);setValue(d);setNotice('');}
 function startDraft(){
  if(externalDirty.current){setNotice('请先核对审核与启用区的待办操作，再新建方案草稿。');return;}
  if(!protocol||!verified||!data?.capabilities?.canConfigure||busy||dirty.current||
    mutation.current.pending()||write.current||templateRequest.current||templates.current.pending())return;
  creating.current={studyId:route.studyId,actorId:actor.current,version:actorVersion.current,from:protocol.id};
  setLatest(null);setNotice('');setError('');
  if(route.protocolId){
   // Changing to the create route triggers a fresh authorization read. Keep
   // the editor closed until that read can no longer discard a first edit.
   history.replaceState(null,'',formalUrl('s11',route.studyId));
   setVerified(false);draftRef.current=null;setDraft(null);return;
  }
  const blank=newProtocolDraft(data,{studyId:route.studyId});
  base.current=serialize(blank);setValue(blank);
 }
 async function save(retry=false){if(!retry&&(!active||draftRef.current?.id!==protocol?.id||protocol&&!dirty.current))return;if(['check','import','retry'].includes(templateOperation.current)||templates.current.pending()||write.current||!route||!draftRef.current||!verified||data?.capabilities?.canConfigure!==true)return;if(!retry&&protocolLengthIssue(draftRef.current))return;const writeToken=Symbol('write');write.current=writeToken;setBusy(true);setError('');const token=++seq.current;const submitted=structuredClone(draftRef.current);try{let result;if(retry)result=await mutation.current.retry();else{const {title,purpose,primaryOutcomes,secondaryOutcomes,methodsSummary,populationSummary,statisticsSummary,visitPlans}=submitted;const body={title,purpose,primaryOutcomes,secondaryOutcomes,methodsSummary,populationSummary,statisticsSummary,visitPlans,...(protocol?{expectedRevision:formalExpectedRevision(submitted,protocol)}:{})};result=await mutation.current.submit(path+'/protocols'+(protocol?'/'+encodeURIComponent(protocol.id)+'/configuration':''),protocol?'PUT':'POST',body);}if(token!==seq.current)return;setUnknown(false);const saved=result.protocol;creating.current=null;setData(old=>({...old,outcomes:[...(old.outcomes??[]).filter(o=>!result.scoreOutcomes?.some(row=>row.id===o.id)),...result.scoreOutcomes??[]],protocols:[...(old.protocols??[]).filter(x=>x.id!==saved.id),saved]}));if(serialize(draftRef.current)===serialize(submitted)){base.current=serialize(saved);setValue(structuredClone(saved));savedFocus.current=saved.id;setNotice('草稿已保存。');}else setNotice('已保存本次提交；之后的修改仍未保存。');setLatest(null);if(!route.protocolId)history.replaceState(null,'',formalUrl('s11',route.studyId,saved.id));}catch(e){if(token!==seq.current)return;setUnknown(Boolean(e.unknown));setError(e.status===409?'方案已有更新或提交冲突；输入已保留，请核对最新版本。':e.message);}finally{if(write.current===writeToken){write.current=null;if(token===seq.current)setBusy(false);}}}
 async function templateAction(kind,source=null,cursor=null){
  if(!route||!verified||restricted||data?.capabilities?.canConfigure!==true||write.current||templateRequest.current)return;
  let live;try{live=readFormalRoute(pageId,location.search);}catch{return;}
  const identity=getPlatformUser();
  if(live.studyId!==route.studyId||live.protocolId!==route.protocolId||identity.id!==actor.current||identity.authVersion!==actorVersion.current)return;
  templates.current.setContext({accountId:actor.current,authVersion:actorVersion.current,studyId:route.studyId,url:location.pathname+location.search,canConfigure:true});
  const isWrite=kind==='import'||kind==='retry';
  if(isWrite&&(dirty.current||externalDirty.current||mutation.current.pending())){setTemplateView(old=>({...old,error:'请先保存当前修改，再带入模板。'}));return;}
  const requestToken=Symbol('template-ui'),binding=JSON.stringify([actor.current,actorVersion.current,location.pathname+location.search]),inputEpoch=editEpoch.current;
  templateRequest.current=requestToken;templateOperation.current=kind;if(isWrite){write.current=requestToken;setBusy(true);++seq.current;}
  setTemplateView(old=>({...old,busy:true,error:'',...(kind==='retry'?{missing:false}:{})}));
  const current=()=>templateRequest.current===requestToken&&binding===JSON.stringify([actor.current,actorVersion.current,location.pathname+location.search]);
  try{
   let result;
   if(kind==='search')result=await templates.current.search(templateView.search,cursor);
   else if(kind==='preview')result=await templates.current.preview(source.sourceStudyId,source.sourceProtocolId);
   else if(kind==='check')result=await templates.current.check();
   else if(kind==='retry')result=await templates.current.retry();
   else result=await templates.current.import();
   if(!current())return;
   if(kind==='search'){setTemplateView(old=>({...old,items:cursor?[...(old.items??[]),...result.items]:result.items,nextCursor:result.nextCursor,preview:null}));return;}
   if(kind==='preview'){setTemplateView(old=>({...old,preview:result,missing:false}));return;}
   if(result.found===false){setTemplateView(old=>({...old,missing:true,error:'暂未查到可确认的带入结果。请保留本次请求，继续核对或明确重试。'}));return;}
   const saved={...result.protocol,origin:result.origin};
   setTemplateView(old=>({...old,preview:null,pending:false,missing:false,created:saved}));
   if(inputEpoch!==editEpoch.current||dirty.current||externalDirty.current){setNotice('新草稿已带入；之后的修改仍保留，请先保存当前输入。');return;}
   const configuration=await client.current.request(path+'/configuration');if(!current())return;
   if(inputEpoch!==editEpoch.current||dirty.current||externalDirty.current){setNotice('新草稿已带入；之后的修改仍保留，请先保存当前输入。');return;}
   const fresh=configuration.protocols.find(p=>p.id===saved.id);if(!fresh)throw Error('新草稿已带入，请从方案列表核对。');
   creating.current=null;setData(configuration);base.current=serialize(fresh);setValue(structuredClone(fresh));setLatest(null);setNotice('已从已审核方案带入新草稿，请核对并完善当前研究安排。');
   history.replaceState(null,'',formalUrl('s11',route.studyId,saved.id));
  }catch(e){if(current()){setTemplateView(old=>({...old,...([401,403,404].includes(e.status)?{items:null,preview:null,nextCursor:null}:{}),error:e.message,pending:Boolean(templates.current.pending())}));if(e.status===401)window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));}}
  finally{if(templateRequest.current===requestToken){templateRequest.current=null;templateOperation.current=null;setTemplateView(old=>({...old,busy:false,pending:Boolean(templates.current.pending())}));}if(write.current===requestToken){write.current=null;setBusy(false);}}
 }
 const originSummary=p=>p?.origin?.kind==='preparation'?<div className="ep-template-origin">
  <p>来自方案 v{p.origin.basis} · 执行准备第 {p.origin.revisionNo} 版{p.origin.templateVersion?' · 已审模板 v'+p.origin.templateVersion:''}</p>
  {p.status==='draft'&&<p>请核对结局和访视安排，填写本研究的执行政策后提交审核。</p>}
 </div>:p?.origin&&<div className="ep-template-origin"><p>由已审核方案 v{p.origin.sourceVersionNumber} 带入。</p>{p.status==='draft'&&<p>源研究的执行政策未带入；人群分组与访视分支、同意与独立审阅须在当前研究确认。</p>}<details><summary>查看固定来源</summary><p>源研究：{p.origin.sourceStudyId}</p><p>源方案：{p.origin.sourceProtocolId} · v{p.origin.sourceVersionNumber}</p>{p.origin.importedAt&&<p>带入时间：{p.origin.importedAt}</p>}<p>固定来源标识：{p.origin.sourceFingerprint}</p></details></div>;
 const templatePicker=pageId==='s11'&&data?.capabilities?.canConfigure===true&&<details className="ep-template-picker" open={templateView.pending||undefined}>
  <summary>从已审核方案带入</summary><p>选择可复用的已审核方案，核对差异后创建新草稿；原方案保留。</p>
  <div className="ep-template-search"><label className="ep-label">搜索已审核方案<input type="search" value={templateView.search} onChange={e=>setTemplateView(old=>({...old,search:e.target.value}))} maxLength={120}/></label><Button disabled={busy||templateView.busy||templateView.pending||!verified} onClick={()=>templateAction('search')}>搜索</Button></div>
  {templateView.error&&<p className="ep-error" role="alert">{templateView.error}</p>}
  {templateView.busy&&<p role="status">正在核对模板…</p>}
  {templateView.items&&<ul>{templateView.items.map(item=><li key={item.sourceProtocolId}><p>{item.title} · v{item.versionNumber}<br/>{item.studyTitle}</p><Button disabled={busy||templateView.busy||templateView.pending||!verified} onClick={()=>templateAction('preview',item)}>预览差异</Button></li>)}</ul>}
  {templateView.items?.length===0&&<p>暂无可复用的已审核方案，可调整搜索词或继续手动配置。</p>}
  {templateView.nextCursor&&<Button disabled={busy||templateView.busy||templateView.pending||!verified} onClick={()=>templateAction('search',null,templateView.nextCursor)}>查看更多方案</Button>}
  {templateView.preview&&<section aria-label="核对模板差异" className="ep-template-review"><h3>核对模板差异</h3><p>{templateView.preview.source.title} · 已审核 v{templateView.preview.source.versionNumber}</p><p>{templateView.preview.targetBaseline?'以本研究最新'+(templateView.preview.targetBaseline.status==='draft'?'草稿':'方案')+' v'+templateView.preview.targetBaseline.versionNumber+' 为比较基准。':'本研究尚无已保存方案。'}</p><p>带入结果：新草稿，原方案保留。源研究的执行政策不带入；人群分组与访视分支、同意与独立审阅须在当前研究确认。</p><ul>{templateView.preview.differences.map(d=><li key={d.area}>{d.label}：{{added:'新增',same:'相同',changed:'变化'}[d.state]}</li>)}</ul>
   <details><summary>查看模板固定内容</summary><p>{templateView.preview.configuration.purpose||'研究目的待确认'}</p>{templateView.preview.configuration.visitPlans.map(v=><div key={v.code}><p>{v.name} · 顺序 {v.sequence} · 相对起始日 {display(v.targetDayOffset)} · 提前 {display(v.windowBeforeDays)} 天 · 延后 {display(v.windowAfterDays)} 天</p><ul>{v.requirements.map(q=><li key={q.kind+q.code}>{q.name} · {q.required?'必采':'选采'}{originalPurpose(q)&&' · '+originalPurpose(q)}</li>)}</ul></div>)}{templateView.preview.forms.map(f=><details key={f.id}><summary>{f.name} · 固定 v{f.versionNumber}</summary><FormPreview schema={f.schema}/><p>计分算法：{f.scoring?.algorithm??'无计分定义'}</p></details>)}{templateView.preview.scales.map(s=><p key={s.id}>{s.name} · 固定 v{s.versionNumber}{s.versionLabel?' · '+s.versionLabel:''}</p>)}{templateView.preview.outcomes.map(o=><p key={o.id}>{o.name} · v{o.versionNumber} · 单位：{o.unit??'未指定'} · 方向：{o.direction??'未指定'} · 字段：{o.dataFieldKey??o.scoreKey??'待确认'} · 时点：{o.timepointCode??'待确认'}</p>)}</details>
   {templateView.preview.blockers?.length>0&&<ul role="alert">{templateView.preview.blockers.map((b,i)=><li key={b.code+String(i)}>{b.message}</li>)}</ul>}
   {(dirty.current||externalDirty.current)&&<p role="status">请先保存当前修改，再带入模板。</p>}
   <Button primary disabled={!verified||busy||templateView.busy||templateView.pending||dirty.current||externalDirty.current||unknown||!templateView.preview.canImport} onClick={()=>templateAction('import')}>确认差异并带入草稿</Button>
  </section>}
  {templateView.pending&&<div className="ep-actions"><p>上次带入结果尚未确认，请先核对。</p><Button primary disabled={busy||templateView.busy||!verified} onClick={()=>templateAction('check')}>核对上次带入结果</Button>{templateView.missing&&<Button disabled={busy||templateView.busy||!verified} onClick={()=>templateAction('retry')}>按原请求重试带入</Button>}<a href={formalUrl('s02',route.studyId)} target="_blank" rel="noopener noreferrer">在新标签页核对已保存方案</a></div>}
  {templateView.created&&templateView.created.id!==protocol?.id&&<p>新草稿 v{templateView.created.versionNumber} 已带入。<a href={formalUrl('s11',route.studyId,templateView.created.id)}>继续编辑新草稿</a></p>}
 </details>;
 const go=(label,url)=><Button onClick={e=>navigate(url,e)}>{label}</Button>;
 const missingTime=missingVisitField(draft?.visitPlans??[]);
 const copyWindowFrom=windowSource(draft?.visitPlans??[]);
 const field=(label,key,rows=1)=><label className="ep-label">{label}{rows>1?<textarea id={'prep-'+key} aria-label={label} rows={rows} value={draft?.[key]??''} onChange={e=>change(x=>{x[key]=e.target.value;})}/>:<input aria-label={label} value={draft?.[key]??''} onChange={e=>change(x=>{x[key]=e.target.value;})}/>}</label>;
 const lengthIssue=protocolLengthIssue(draft);
 const active=pageId==='s11'&&verified&&data?.capabilities?.canConfigure===true&&(!route?.protocolId||route.protocolId===protocol?.id)&&(!draft?.id||protocol?.status==='draft')&&!restricted;
 const editor=pageId==='s11'&&!restricted&&Boolean(data&&draft);
 const showPersonnel=editor&&data.capabilities?.canConfigure===true&&hasPair(draft.visitPlans)&&!pairIssues(draft.visitPlans).length;
 const canRevise=editor&&data.capabilities?.canConfigure&&protocol&&protocol.status!=='draft'&&!dirty.current;
 const other=canRevise&&selectFormalProtocol(data.protocols.filter(p=>
  p.status==='draft'||(p.status==='pending_review'&&p.versionNumber>protocol.versionNumber)
 )).protocol;
 const switchingBlocked=!verified||busy||unknown||templateView.busy||templateView.pending;
 return <main ref={root} className="platform-main execution-preparation"><div className="wf-content ep-content"><section className="ep-summary">
  <h2>{data?.study?.title??'研究方案'}</h2>
  {editor?<p>{unknown?'保存结果待核对':!verified?'配置权限待核对':templateView.pending?'方案带入结果待核对':formalStatusHint(protocol,data.capabilities?.canConfigure===true)}</p>:<p>{protocol?'方案 v'+protocol.versionNumber+' · '+protocolStatusLabel(protocol.status):!data?(unavailable?'研究方案待核对':restricted||error?'研究方案暂不可用':'正在核对研究身份…'):route?.protocolId?'方案不存在或当前不可查看。':'尚未保存方案草稿'}</p>}
  <div className="ep-actions">
   {route&&go(route.reviewList?'返回方案审核':route.governance?'返回治理总览':'返回研究概览',formalBackHref(route))}
   {route&&pageId!=='s02'&&go('查看研究方案',formalUrl('s02',route.studyId,route.protocolId))}
   {showPersonnel&&<PrepJump target="personnel">采集分工</PrepJump>}
   {other&&<Button disabled={switchingBlocked} onClick={e=>navigate(formalUrl('s11',route.studyId,other.id),e)}>{other.status==='draft'?'继续编辑草稿':'查看待审方案'} v{other.versionNumber}</Button>}
   {canRevise&&<Button disabled={switchingBlocked} onClick={startDraft}>新建方案草稿</Button>}
   {editor&&!protocol&&creating.current&&go('返回原方案',formalUrl('s11',route.studyId,creating.current.from))}
  </div>
  {editor&&originSummary(protocol)}
  {editor&&templatePicker}
 </section>
 {unavailable&&<p role="alert" className="ep-error">
  {unavailable==='identity'?'暂时无法核对登录状态。':'暂时无法读取研究配置。'}
  {dirty.current?' 未保存的输入已保留。':''}
  <Button disabled={busy} onClick={()=>{if(unavailable==='identity')window.dispatchEvent(new Event('qiyan:auth-refresh'));else void load(false,true);}}>重新核对</Button>
 </p>}
 {error&&<p role="alert" className="ep-error">{error}{dirty.current?' 未保存输入已保留。':''}{!restricted&&error.includes('冲突')&&<Button type="button" onClick={async()=>{try{const x=await client.current.request(path+'/configuration');setLatest(x.protocols?.find(p=>p.id===protocol?.id)??null);}catch(e){setError(e.message);}}}>核对最新版本</Button>}</p>}{latest&&<Card title="最新已保存方案"><p>{latest.title} · v{latest.versionNumber} · {protocolStatusLabel(latest.status)}</p><p>{latest.purpose||'研究目的待确认'}</p><p>当前输入仍保留；重新读取将放弃当前修改。</p><Button onClick={e=>setLeave({reload:true,trigger:e.currentTarget})}>放弃修改并读取最新版本</Button></Card>}{notice&&notice!=='草稿已保存。'&&<p role="status" className="ep-notice">{notice}</p>}{busy&&!data&&<p role="status">正在读取研究方案…</p>}{restricted&&<p role="alert">当前账号无法继续查看此研究，请重新核对权限。</p>}
 {!restricted&&data&&pageId==='s02'&&<Card title="研究方案">{data.protocols?.length?<ul>{data.protocols.map(p=><li key={p.id}><strong>{p.title||'未命名草稿'}</strong> · v{p.versionNumber} · {protocolStatusLabel(p.status)} {go('查看详情',formalUrl('s07',route.studyId,p.id))}{originSummary(p)}</li>)}</ul>:<p>尚无方案草稿。</p>}{data.capabilities?.canConfigure&&go('配置研究方案',formalUrl('s11',route.studyId))}</Card>}
 {!restricted&&data&&pageId==='s07'&&<Card title="方案详情">{protocol?<><p>{protocol.title} · v{protocol.versionNumber} · {protocolStatusLabel(protocol.status)}</p>{originSummary(protocol)}<p>{protocol.purpose||'研究目的待确认'}</p>{[['研究方法',protocol.methodsSummary],['研究人群',protocol.populationSummary],['统计计划',protocol.statisticsSummary]].map(([label,value])=><p key={label}>{label}：{value||'待确认'}</p>)}{[['主要结局',protocol.primaryOutcomes],['次要结局',protocol.secondaryOutcomes]].map(([label,items])=><p key={label}>{label}：{items?.map(ref=>{const o=data.outcomes?.find(x=>x.id===ref.outcomeDefinitionId&&x.versionNumber===ref.versionNumber);return o?(o.sourceType==='form_score'?(protocol.visitPlans?.find(v=>v.code===o.timepointCode)?.name||o.timepointCode)+' · '+o.name:o.name+' v'+o.versionNumber):'已固定版本当前不可用';}).join('、')||'待确认'}</p>)}<p>访视安排</p><ul>{protocol.visitPlans?.map(v=><li key={v.id}>{v.name}（顺序 {display(v.sequence)}，相对起始日 {display(v.targetDayOffset)}，提前 {display(v.windowBeforeDays)} 天，延后 {display(v.windowAfterDays)} 天）<ul>{v.requirements?.map(r=>{const source=r.kind==='form_response'?data.forms?.find(x=>x.id===r.config?.formVersionId):data.scales?.find(x=>x.id===r.config?.scaleVersionId);return <li key={r.id}>{r.name} · {r.required?'必采':'选采'} · {originalPurpose(r)||(source?'v'+source.versionNumber:'已固定版本当前不可用')}{r.kind==='form_response'?' · '+captureModes(r.config).map(m=>m==='researcher'?'研究人员录入':'受试者自填').join(' / '):''}{r.kind==='form_response'&&source?.schema&&<InstrumentPreview form={source}/>}</li>;})}</ul></li>)}</ul>{data.capabilities?.canConfigure&&protocol.status==='draft'&&go('继续编辑',formalUrl('s11',route.studyId,protocol.id))}</>:<p>方案不存在或当前不可查看。</p>}</Card>}
 {editor&&<><form className="ep-form" onSubmit={e=>{e.preventDefault();void save();}}><fieldset className="ep-controls" disabled={!active||busy||unknown||templateView.pending}><Card title="执行准备配置">
 {!protocol&&active&&!unknown&&data.projectDefaults&&<p>已带入课题信息，请核对后补充。</p>}
 {active&&!unknown&&<><PrepLinks saved={!!protocol&&!dirty.current}/>
  {!protocol&&creating.current&&<TextReuse draft={draft} source={data.protocols.find(p=>p.id===creating.current.from)} change={change}/>}</>}
 {lengthIssue&&<p role="alert">{lengthIssue}</p>}
 {field('方案名称','title')}{field('研究目的','purpose',3)}{field('研究方法','methodsSummary',3)}{field('研究人群','populationSummary',3)}</Card>
 <Card title={<span id="prep-visits" tabIndex={-1}>1. 访视安排</span>}>
 {active&&!draft.visitPlans.length&&<VisitSchedule change={change}/>}
 {draft.visitPlans.length>0&&<AnalysisSetup separateSetup={showPersonnel} studyId={route.studyId} canConfigure={data.capabilities?.canConfigure===true} readOnly={!active} visits={draft.visitPlans} onChange={visits=>change(d=>{d.visitPlans=visits;})}
 lockedCodes={(data.outcomes??[]).filter(o=>[...draft.primaryOutcomes,...draft.secondaryOutcomes].some(x=>x.outcomeDefinitionId===o.id)).map(o=>o.timepointCode)}
 onBaseline={code=>change(d=>{
  d.visitPlans.find(v=>v.code===code).code='BASELINE';
  for(const ref of [...d.primaryOutcomes,...d.secondaryOutcomes]){
   if(ref.formVersionId&&ref.timepointCode===code)ref.timepointCode='BASELINE';
  }
 })}/>}
 {!active?<VisitSummary visits={draft.visitPlans}/>:<>{draft.visitPlans.map((v,i)=><fieldset key={v.id??i}><legend>访视 {i+1}</legend><div className="ep-grid">{[['name','访视名称'],['code','访视标识']].map(([k,l])=><label className="ep-label" key={k}>{l}<input value={v[k]??''} onChange={e=>change(d=>{d.visitPlans[i][k]=e.target.value;})}/></label>)}<label className="ep-label">访视顺序<input type="number" min="1" value={v.sequence??''} onChange={e=>change(d=>{d.visitPlans[i].sequence=e.target.value===''?null:Number(e.target.value);})}/></label><label className="ep-label">起始事件<select id={'prep-visit-'+i+'-anchor'} value={v.anchor??''} onChange={e=>change(d=>{d.visitPlans[i].anchor=e.target.value||null;})}><option value="">待确认</option><option value="enrollment">入组</option><option value="randomization">随机分组</option><option value="first_intervention">首次干预</option><option value="intervention_start">干预开始</option><option value="previous_visit">上次访视</option><option value="custom_event">指定事件</option></select></label>{v.anchor==='custom_event'&&<label className="ep-label">事件名称<input value={v.anchorEventKey??''} onChange={e=>change(d=>{d.visitPlans[i].anchorEventKey=e.target.value;})}/></label>}{[['targetDayOffset','相对起始日（天）'],['windowBeforeDays','允许提前（天）'],['windowAfterDays','允许延后（天）']].map(([k,l])=><label className="ep-label" key={k}>{l}<input id={'prep-visit-'+i+'-'+k} type="number" step="1" value={v[k]??''} onChange={e=>change(d=>{d.visitPlans[i][k]=e.target.value===''?null:Number(e.target.value);})}/></label>)}</div>
 {copyWindowFrom===i&&<Button onClick={()=>change(d=>fillMissingWindows(d.visitPlans,i))}>用本次提前、延后天数补齐其他访视空白项</Button>}
 <p>采集要求</p>{v.requirements.map((r,j)=>r.kind==='modality_file'&&r.config?.sourceKind==='raw'?null:<div className="ep-requirement" key={r.id??j}><p>{r.name} <label><input type="checkbox" checked={r.required===true} onChange={e=>change(d=>{d.visitPlans[i].requirements[j].required=e.target.checked;})}/>必采</label> <Button onClick={()=>change(d=>{d.visitPlans[i].requirements.splice(j,1);})}>移除</Button></p>{r.kind==='form_response'&&<CaptureModeField name={r.name} config={r.config} form={data.forms?.find(form=>form.id===r.config?.formVersionId)} onChange={modes=>change(d=>{d.visitPlans[i].requirements[j].config={...r.config,allowedCaptureModes:modes};})}/> }</div>)}{active&&<VisitInstruments data={data} visit={v} visits={draft.visitPlans} onAdd={items=>change(d=>{
  for(const {index,requirement} of items)d.visitPlans[index].requirements.push(requirement);
 })}/>}<label className="ep-checkbox"><input type="checkbox" checked={v.required===true} onChange={e=>change(d=>{d.visitPlans[i].required=e.target.checked;})}/>必需访视</label><label className="ep-checkbox"><input type="checkbox" checked={v.allowRepeat===true} onChange={e=>change(d=>{d.visitPlans[i].allowRepeat=e.target.checked;})}/>允许重复</label><Button onClick={()=>change(d=>{d.visitPlans.splice(i,1);})}>移除访视</Button></fieldset>)}<div className="ep-actions"><Button onClick={()=>change(d=>{d.visitPlans.push(manualVisit(d,data.outcomes));})}>添加访视</Button>{active&&!!draft.visitPlans.length&&<PrepJump target="outcomes">核对量表结局</PrepJump>}</div></>}</Card>
 </fieldset>
 {showPersonnel&&<fieldset className="ep-controls" disabled={switchingBlocked}>
  <FeatureSetup key={route.studyId} studyId={route.studyId} readOnly={!active} value={getFeatureSetup(draft.visitPlans)}
   onChange={value=>change(d=>{d.visitPlans=withFeatureSetup(d.visitPlans,value);})}/>
 </fieldset>}
 <fieldset className="ep-controls" disabled={!active||busy||unknown||templateView.pending}>
 <Card title="2. 表单与量表版本"><AssignedVersions data={data} visits={draft.visitPlans} active={active}/></Card>
 <Card title={<span id="prep-outcomes" tabIndex={-1}>3. 结局定义</span>}><ScoreOutcomes draft={draft} data={data} change={change}/>{data.outcomes?.some(o=>o.sourceType!=='form_score')&&['primaryOutcomes','secondaryOutcomes'].map((key,i)=><fieldset key={key}><legend>{i?'次要结局':'主要结局'}</legend>{data.outcomes?.filter(o=>o.sourceType!=='form_score').map(o=><label className="ep-checkbox" key={o.id}><input type="checkbox" checked={draft[key].some(x=>x.outcomeDefinitionId===o.id&&x.versionNumber===o.versionNumber)} onChange={e=>change(d=>{d[key]=e.target.checked?[...d[key],{outcomeDefinitionId:o.id,versionNumber:o.versionNumber}]:d[key].filter(x=>x.outcomeDefinitionId!==o.id);})}/>{o.name} · v{o.versionNumber}</label>)}</fieldset>)}
 {active&&<PrepJump target="statisticsSummary">填写统计计划</PrepJump>}</Card>
 {(draft.primaryOutcomes.length>0||draft.secondaryOutcomes.length>0)&&<Card title="4. 结局与采集映射">{[...draft.primaryOutcomes,...draft.secondaryOutcomes].map(x=>{const selection=scoreSelection(x,data);if(selection)return <ScoreMapping key={JSON.stringify(selection)} selection={selection} data={data} visits={draft.visitPlans}/>;const o=data.outcomes?.find(y=>y.id===x.outcomeDefinitionId&&y.versionNumber===x.versionNumber);const mapping=describeOutcomeMapping(o,data.forms,data.scales,draft.visitPlans);return <div key={x.outcomeDefinitionId}><p>{o?.name??'结局不可用'}：{mapping.source}{mapping.visit?' · '+mapping.visit:''}</p>{(mapping.sourceKey||mapping.visitKey)&&<details><summary>查看映射详情</summary>{mapping.sourceKey&&<p>采集字段标识：{mapping.sourceKey}</p>}{mapping.visitKey&&<p>访视标识：{mapping.visitKey}</p>}</details>}</div>;})}</Card>}
 </fieldset>
 <Card><fieldset className="ep-controls" disabled={!active||busy||unknown||templateView.pending}>
 {field('统计计划','statisticsSummary',3)}
 {active&&<StatisticsFill draft={draft} data={data} change={change}/>}</fieldset>
 {verified&&data.capabilities?.canConfigure===true&&!showPersonnel&&<fieldset className="ep-controls" disabled={switchingBlocked}>
  <FeatureAssignment statsOnly studyId={route.studyId}/>
 </fieldset>}</Card>
<div id="prep-save" tabIndex={-1} className="ep-actions" style={{scrollMarginTop:96}}>
 {active&&!unknown&&!draft.primaryOutcomes.length&&(draft.visitPlans.length
  ?<PrepJump target="outcomes">送审前选择主要结局</PrepJump>
  :<PrepJump target="visits">送审前安排访视</PrepJump>)}
 {active&&!unknown&&missingTime&&<PrepJump target={'visit-'+missingTime.i+'-'+missingTime.key}>补齐访视 {missingTime.i+1} 的{missingTime.label}</PrepJump>}
 {notice==='草稿已保存。'&&!dirty.current&&protocol?.status==='draft'&&<span role="status">草稿已保存。</span>}{data.capabilities?.canConfigure&&(!protocol||protocol.status==='draft')&&<Button primary={(dirty.current||!protocol)&&!(templateView.preview?.canImport&&!dirty.current)} type="submit" disabled={!active||busy||unknown||templateView.pending||!!lengthIssue||!!protocol&&!dirty.current} loading={busy}>保存方案草稿</Button>}{unknown&&<Button onClick={()=>void save(true)} disabled={busy||!verified||data?.capabilities?.canConfigure!==true}>核对上次保存结果</Button>}</div></form></>}
 {!restricted&&data&&protocol&&['s11','s07'].includes(pageId)&&<ExecutionRelease personnelLink={showPersonnel&&!dirty.current} key={protocol.id} studyId={route.studyId} protocolId={protocol.id} protocolRevision={protocol.revision} blocked={dirty.current||unknown||templateView.pending||Boolean(write.current)} onChanged={()=>void load(false,true)} onDirtyChange={value=>{externalDirty.current=value;}}/>}
 {leave&&<ConfirmDialog title="离开前保留修改" confirmLabel="放弃修改并离开" returnFocus={leave.trigger} fallbackFocus={root.current?.querySelector('button')} onCancel={()=>setLeave(null)} onConfirm={()=>{if(mutation.current.pending()||templates.current.pending()||write.current)return;dirty.current=false;externalDirty.current=false;if(leave.reload){setLeave(null);void load(true);}else location.assign(leave.url);}} confirmDisabled={Boolean(mutation.current.pending()||templates.current.pending()||write.current)}><p>{templates.current.pending()?'模板带入结果尚未确认，请取消并先核对。':write.current?'当前操作正在保存，请稍候再离开。':unknown?'上次保存结果尚未确认，请先核对结果。':'未保存的输入将被放弃，可取消并先保存草稿。'}</p></ConfirmDialog>}</div></main>;
}
