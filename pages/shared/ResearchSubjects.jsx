import SubjectVisitForms from './SubjectVisitForms.jsx';
import {SubjectNavigation} from './SubjectNavigation.jsx';
import SubjectSafety from './SubjectSafety.jsx';
import SubjectDataPanel from './SubjectDataPanel.jsx';
import {subjectDataHref} from '../../src/study-data-navigation.js';
import{RegisteredMediaList}from'./AgentMediaIngest.jsx';
import StudySimulationNotice from './StudySimulationNotice.jsx';
import EnrollmentCheck from './EnrollmentCheck.jsx';
import StudyCenterAttribution from './StudyCenterAttribution.jsx';
import {enrollmentDecisionDate,enrollmentRequestHash} from '../../src/enrollment-check-session.js';
import {formatDueVisitDate} from '../../src/study-due-visits-session.js';
import {captureUrl} from '../../src/formal-capture-session.js';
import React,{useEffect,useRef,useState} from 'react';
import {Button,Card} from './Components.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import {createResearchProjectsClient} from '../../src/research-projects-session.js';
import {getPlatformUser} from '../../src/platform-user.js';
import {readSubjectRoute,subjectUrl,validSubjectPending,participationIssueLabel,makeSubjectTombstone,validSubjectTombstone,validSubjectReceipt,matchesSubjectCreation,readSubjectCreation} from '../../src/research-subjects-session.js';
import './research-projects.css';
import './research-execution-preparation.css';
import './research-subjects.css';
const label={screening:'筛选',research_consent:'研究参与同意',data_use_consent:'数据使用同意',exit:'退出研究'},decisions={passed:'合格',failed:'不合格',granted:'已同意',withdrawn:'已撤回',not_applicable:'不适用',exited:'已退出'},status={enrolled:'已入组',grouped:'已入组',in_progress:'进行中',withdrawn:'已结束',planned:'计划中',pending_anchor:'等待安排',due_soon:'即将到期',overdue:'已逾期',completed:'已完成',cancelled:'已取消'};
const blank=()=>({evidence:'',reason:'',signer:'',effectiveAt:'',decision:''});
export default function ResearchSubjects({pageId}){
 const mediaClient=useRef(null);if(!mediaClient.current)mediaClient.current=createResearchProjectsClient();
 let route,invalid;try{route=readSubjectRoute(pageId,location.search);}catch(e){invalid=e.message;}
 const [data,setData]=useState(null),[participation,setParticipation]=useState(null),[query,setQuery]=useState(''),[draft,setDraft]=useState(''),[form,setForm]=useState(blank),[kind,setKind]=useState(''),[pending,setPending]=useState(null),[verified,setVerified]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(invalid||''),[notice,setNotice]=useState(''),[confirm,setConfirm]=useState(null),[leave,setLeave]=useState(null);
 const [flow,setFlow]=useState({}),[retryReady,setRetryReady]=useState(false),flowGuard=useRef({}),confirmCurrent=useRef(null),inputEpoch=useRef(0),retryAllowed=useRef(false),pendingInput=useRef(null);
 const [openedVisit,setOpenedVisit]=useState(undefined);
 const expectedEnrollment=useRef(null);
 const [syncingEnrollment,setSyncingEnrollment]=useState(false);
 const [hash,setHash]=useState(()=>location.hash.slice(1));
 const safetyDirty=useRef(false),leaving=useRef(false);
 const [safetyPending,setSafetyPending]=useState(false);
 useEffect(()=>{
  const onHash=()=>{
   if(safetyDirty.current&&hash==='safety'&&location.hash!=='#safety'){
    const url=location.href;
    history.replaceState(null,'','#safety');
    setLeave({url,trigger:document.activeElement});
    return;
   }
   setHash(location.hash.slice(1));
  };
  window.addEventListener('hashchange',onHash);
  return()=>window.removeEventListener('hashchange',onHash);
 },[hash]);
 const checkedCreate=useRef(null),readInterrupted=useRef(false);
 const actor=useRef(null),epoch=useRef(0),writer=useRef(null),reading=useRef(null),client=useRef(null),state=useRef(null),draftRef=useRef(''),formRef=useRef(blank()),formBase=useRef(null),kindRef=useRef(''),pendingRef=useRef(null),host=useRef(null),version=useRef(null),restored=useRef(false),currentQuery=useRef('');
 const base=route?'/research-studies/'+encodeURIComponent(route.studyId)+'/subjects':'',part=route?.subjectId?base+'/'+encodeURIComponent(route.subjectId)+'/participation':'',storage=id=>'rh-subject-pending:v2:'+encodeURIComponent(JSON.stringify([id,version.current,route.studyId,route.subjectId||'list',location.pathname+location.search]));
 function currentScope(){const u=getPlatformUser();return u.authenticated&&u.id===actor.current&&u.authVersion===version.current&&Number.isSafeInteger(u.authVersion)?{actor:u.id,authVersion:u.authVersion,studyId:route.studyId,subjectId:route.subjectId,url:location.pathname+location.search}:null;}
 function sameScope(value){const next=currentScope();return !!value&&!!next&&JSON.stringify(value)===JSON.stringify(next);}
 function closeConfirm(){confirmCurrent.current=null;setConfirm(null);}
 function removeLegacyCopy(value){try{const name='rh-subject-pending:'+value.actor+':'+value.studyId+':'+(value.subjectId||'list'),old=JSON.parse(sessionStorage.getItem(name)||'null');if(old?.actor===value.actor&&old.authVersion===value.authVersion&&old.studyId===value.studyId&&old.subjectId===value.subjectId&&(old.body?.requestKey??old.requestKey)===value.requestKey)sessionStorage.removeItem(name);}catch{}}
 function retirePriorRead(){
  if(!reading.current)return;
  epoch.current++;reading.current=null;client.current.invalidate();setBusy(false);
 }
 function handleFlow(value){
  if(value.busy&&!flowGuard.current.busy)retirePriorRead();
  if(JSON.stringify(flowGuard.current)!==JSON.stringify(value)){flowGuard.current=value;setFlow(value);}
 }
 function syncParticipation(outcome){
  // Effects can still describe the previous POST. The child's session has
  // settled, so release the guard before refreshing the authorized view.
  if(!currentScope()||!route.subjectId||writer.current)return;
  retirePriorRead();
  handleFlow({...flowGuard.current,busy:false,inFlight:false});
  if(outcome?.phase==='savedAll'&&outcome.view?.subject?.id===route.subjectId&&state.current){
   // The batch already ended with a fresh, policy-bound participation GET.
   state.current={...state.current,participation:outcome.view};
   setParticipation(outcome.view);
   return;
  }
  if(outcome?.phase==='enrolled'){
   expectedEnrollment.current=outcome.result.enrollment.id;
   setSyncingEnrollment(true);
  }
  void refresh(outcome?.phase!=='enrolled');
 }
 function forget(id=actor.current){const old=pendingRef.current;if(old)removeLegacyCopy(old.kind?old:makeSubjectTombstone(old));pendingInput.current=null;if(id&&route)try{sessionStorage.removeItem(storage(id));}catch{}pendingRef.current=null;setPending(null);retryAllowed.current=false;setRetryReady(false);}
 function expire(p){if(!route.subjectId)setNotice('');const tombstone=makeSubjectTombstone(p),body=p.body;removeLegacyCopy(tombstone);if(body?.event&&formRef.current.evidence.trim()===body.event.evidence&&formRef.current.decision===body.event.decision&&formRef.current.reason.trim()===(body.event.reason||'')){formRef.current=blank();kindRef.current='';formBase.current=null;setForm(blank());setKind('');}if(!route.subjectId&&draftRef.current.trim()===body?.subjectId){draftRef.current='';setDraft('');}if(body?.event)for(const key of Object.keys(body.event))delete body.event[key];if(body)for(const key of Object.keys(body))delete body[key];delete p.body;try{sessionStorage.setItem(storage(p.actor),JSON.stringify(tombstone));}catch{try{sessionStorage.removeItem(storage(p.actor));}catch{}setError('待发内容已清除，但暂时无法保留恢复标识，请保持本页并联系管理员。');}pendingRef.current=tombstone;setPending(tombstone);retryAllowed.current=false;setRetryReady(false);setError('上次结果仍待核对；待发内容已过期，不能重新提交。');}
 function clear(){epoch.current++;expectedEnrollment.current=null;setSyncingEnrollment(false);handleFlow({});safetyDirty.current=false;readInterrupted.current=false;checkedCreate.current=null;setNotice('');client.current?.invalidate();pendingInput.current=null;pendingRef.current=null;setPending(null);retryAllowed.current=false;setRetryReady(false);actor.current=null;version.current=null;state.current=null;writer.current=null;reading.current=null;draftRef.current='';formRef.current=blank();formBase.current=null;kindRef.current='';inputEpoch.current++;setDraft('');setForm(blank());setKind('');setData(null);setParticipation(null);setVerified(false);setBusy(false);closeConfirm();restored.current=false;}
 if(!client.current)client.current=createResearchProjectsClient({onAccessLost:e=>{clear();setError(e.status===403?'当前账号无权查看受试者。请联系研究负责人核对课题成员身份，并请租户管理员核对研究组的受试者权限。':e.message);if(e.status===401)window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));}});
 async function refresh(quiet=false){if(!actor.current||writer.current||flowGuard.current.inFlight||flowGuard.current.busy||reading.current||!route)return false;const t=++epoch.current,id=actor.current,reader={};reading.current=reader;if(!quiet)setBusy(true);try{reader.identity=client.current.request('/auth/me');const me=await reader.identity;if(t!==epoch.current)return;if(me.accountId!==id){clear();setError('登录状态已变化，请重新核对。');window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));return;}if(!Number.isSafeInteger(me.authVersion)){readInterrupted.current=true;setVerified(false);setError('暂时无法核对登录状态，请稍后重试。');return;}if(version.current!==null&&version.current!==me.authVersion){clear();setError('登录状态已变化，请重新核对。');window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));return;}version.current=me.authVersion;const result=await client.current.request(route.subjectId?base+'/'+encodeURIComponent(route.subjectId):base+'?'+new URLSearchParams({limit:'20',query:currentQuery.current}));if(t!==epoch.current)return;let next=null;if(route.subjectId&&result.capabilities?.canExecute){try{next=await client.current.request(part);}catch(e){if(e.status===409){
 if(e.code==='NO_EXECUTING_PROTOCOL'&&!result.enrollment){
  result.needsActivation=true;
 }else setNotice(e.message);}else throw e;}}if(t!==epoch.current)return;
 if(expectedEnrollment.current){
  if(result.subject?.id!==route.subjectId||result.enrollment?.id!==expectedEnrollment.current||
    (result.capabilities?.canExecute&&next?.enrollment?.id!==expectedEnrollment.current))
   throw Error('入组已确认，访视安排暂未同步。请重新核对，无需再次入组。');
  expectedEnrollment.current=null;setSyncingEnrollment(false);
 }
 if(!route.subjectId&&!result.capabilities?.canCreate){restored.current=false;pendingRef.current=null;setNotice('');setError('');retryAllowed.current=false;setRetryReady(false);checkedCreate.current=null;setPending(null);closeConfirm();draftRef.current='';setDraft('');}if(route.subjectId&&!result.capabilities?.canExecute){pendingRef.current=null;setPending(null);closeConfirm();restored.current=false;kindRef.current='';formBase.current=null;formRef.current=blank();setKind('');setForm(blank());}state.current={result,participation:next};setData(result);setParticipation(next);setVerified(true);if(readInterrupted.current)checkedCreate.current=null;if(!quiet||route.subjectId||readInterrupted.current)setError(pendingRef.current?.kind?'上次结果仍待核对，请暂勿重新操作。':pendingRef.current?'上次操作结果尚未确认，请先核对。':'');readInterrupted.current=false;if(!restored.current){let p;try{p=JSON.parse(sessionStorage.getItem(storage(id))||sessionStorage.getItem('rh-subject-pending:'+id+':'+route.studyId+':'+(route.subjectId||'list'))||'null');}catch{}const scope={actor:id,authVersion:me.authVersion,studyId:route.studyId,subjectId:route.subjectId,url:location.pathname+location.search},allowed=route.subjectId?result.capabilities?.canExecute:result.capabilities?.canCreate;restored.current=!!allowed;if(allowed&&validSubjectTombstone(p,scope)){pendingRef.current=p;setPending(p);setError('上次结果仍待核对，请暂勿重新操作。');}else if(allowed&&validSubjectPending(p,scope)){pendingRef.current=p;setPending(p);setError('上次操作结果尚未确认，请先核对。');}else if(allowed&&p&&Number.isFinite(p.createdAt)&&p.createdAt<=Date.now()&&validSubjectPending(p,scope,p.createdAt))expire(p);}return true;}catch(e){if(t===epoch.current){readInterrupted.current=true;setVerified(false);setError(expectedEnrollment.current?'入组已确认，访视安排暂未同步。请重新核对，无需再次入组。':e.message||'暂时无法核对，请稍后重试。');}}finally{if(reading.current===reader){reading.current=null;if(!quiet)setBusy(false);}}}
 useEffect(()=>{if(!pending||pending.kind)return;const remaining=Math.max(0,pending.createdAt+900000-Date.now()),name=storage(pending.actor),bound=currentScope(),timer=setTimeout(()=>{if(!pending.body)return;if(pendingRef.current===pending&&sameScope(bound)){expire(pending);return;}const tombstone=makeSubjectTombstone(pending);try{const saved=JSON.parse(sessionStorage.getItem(name)||'null');if((saved?.body?.requestKey??saved?.requestKey)===tombstone.requestKey)sessionStorage.setItem(name,JSON.stringify(tombstone));}catch{try{sessionStorage.removeItem(name);}catch{}}removeLegacyCopy(tombstone);if(pending.body?.event)for(const key of Object.keys(pending.body.event))delete pending.body.event[key];if(pending.body)for(const key of Object.keys(pending.body))delete pending.body[key];delete pending.body;},remaining);timer?.unref?.();},[pending]);
 useEffect(()=>{if(!route)return;const identity=e=>{const u=e.detail??getPlatformUser(),next=u.authenticated&&u.id&&Number.isSafeInteger(u.authVersion)?u.id:null;if(next===actor.current&&u.authVersion===version.current)return;clear();actor.current=next;version.current=next?u.authVersion:null;setError(next?'':'请登录后继续。');if(next)void refresh();};window.addEventListener('qiyan:user-change',identity);identity({detail:getPlatformUser()});const focus=()=>{if(document.visibilityState==='visible')void refresh(true);},guarded=()=>safetyDirty.current||draftRef.current||kindRef.current||pendingRef.current||writer.current||flowGuard.current.dirty||flowGuard.current.inFlight||flowGuard.current.pending,unload=e=>{if(!leaving.current&&guarded()){e.preventDefault();e.returnValue='';}},navigate=e=>{if(!guarded()||e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;const a=e.target.closest('a[href],.qiyan-context-breadcrumb button[data-study-href]');if(!a||a.target==='_blank')return;const url=new URL(a.href||a.dataset.studyHref,location.href);if(url.origin!==location.origin||url.href===location.href)return;e.preventDefault();setLeave({url:url.href,trigger:a});};window.addEventListener('focus',focus);document.addEventListener('visibilitychange',focus);window.addEventListener('beforeunload',unload);document.addEventListener('click',navigate,true);const timer=setInterval(focus,30000);return()=>{clear();clearInterval(timer);window.removeEventListener('qiyan:user-change',identity);window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',focus);window.removeEventListener('beforeunload',unload);document.removeEventListener('click',navigate,true);};},[route?.studyId,route?.subjectId,location.pathname,location.search]);
 // Restore the original operation after a lost response, refresh or reconnect.
 // Never resend on mount. The marker is scoped to the actor, login and study.
 useEffect(()=>{
  if(pageId!=='s03'||!pending||pendingRef.current!==pending||!verified||busy||writer.current)return;
  const key=pending.requestKey??pending.body?.requestKey;
  if(!key||checkedCreate.current===key)return;
  if(pending.body){
   draftRef.current=pending.body.subjectId;
   setDraft(draftRef.current);
  }
  void checkReceipt();
 },[pending,verified,busy]);
 useEffect(()=>{
  if(pageId!=='s03'||!pending)return;
  const reconnect=()=>{if(pendingRef.current===pending&&!writer.current)void checkReceipt();};
  window.addEventListener('online',reconnect);
  return()=>window.removeEventListener('online',reconnect);
 },[pending,verified,busy]);
 const selecting=hash==='enrollment'&&verified&&data?.capabilities?.canExecute;
 async function more(){if(!verified||busy||!data?.nextCursor)return;const t=++epoch.current,id=actor.current,old=state.current.result;setBusy(true);try{const params=new URLSearchParams({limit:'20',query:currentQuery.current,cursor:old.nextCursor}),result=await client.current.request(base+'?'+params);if(t!==epoch.current||id!==actor.current)return;if(!Array.isArray(result.items)||result.items.some(x=>old.items.some(y=>y.id===x.id))||result.nextCursor===old.nextCursor)throw Error('列表暂时无法继续读取。');const merged={...result,items:[...old.items,...result.items]};state.current={result:merged,participation:null};setData(merged);}catch(e){if(t===epoch.current)setError(e.message);}finally{if(t===epoch.current)setBusy(false);}}
 function updateForm(field,value){inputEpoch.current++;const next={...formRef.current,[field]:value};formRef.current=next;setForm(next);}
 function choose(k){if(flowGuard.current.busy||flowGuard.current.hasIntent||flowGuard.current.dirty)return;inputEpoch.current++;closeConfirm();kindRef.current=k;formBase.current=k?{id:state.current?.participation?.policy?.id,hash:state.current?.participation?.policy?.contentHash,lastEventId:state.current?.participation?.events?.at(-1)?.id??null}:null;setKind(k);formRef.current=blank();setForm(blank());setNotice('');}
 async function currentCreationIdentity(bound,t,retry=false){
  const identity=reading.current?.identity;
  if(!identity&&!retry)return true;
  const me=await (identity??client.current.request('/auth/me'));
  if(t!==epoch.current||!sameScope(bound))return false;
  if(me.accountId===bound.actor&&me.authVersion===bound.authVersion)return true;
  clear();setError('登录状态已变化，请重新核对。');
  window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));
  return false;
 }
 async function send(path,body,retry=false){
  if(writer.current||!verified||!currentScope()||flowGuard.current.busy||flowGuard.current.hasIntent||flowGuard.current.dirty)return;if(reading.current&&route.subjectId){setError('正在核对当前状态，请稍后重试。');return;}if(!retry&&pendingRef.current||retry&&!retryAllowed.current)return;
  const bound=currentScope(),t=++epoch.current,token=Symbol(),startInput=inputEpoch.current;writer.current=token;setBusy(true);setError('');let p=pendingRef.current,committed=false;
  try{
   if(!route.subjectId){
    // A click may arrive during a silent list refresh. Share its identity
    // check and supersede the list read instead of discarding the click.
    checkedCreate.current=null;
    setNotice('正在建档，请勿重复提交。');
    if(!await currentCreationIdentity(bound,t,retry)||t!==epoch.current||!sameScope(bound))return;
   }
   if(!retry){const content={...body,requestKey:crypto.randomUUID()},hash=await enrollmentRequestHash(content);if(t!==epoch.current||!sameScope(bound))return;p={...bound,createdAt:Date.now(),path,method:'POST',body:content,requestHash:hash,...(route.subjectId?{protocolId:state.current?.participation?.protocol?.id}:{})};if(!validSubjectPending(p,bound))throw Error('输入无法核对，请检查后重试。');try{sessionStorage.setItem(storage(actor.current),JSON.stringify(p));}catch{throw Error('无法保留本次请求，请检查浏览器存储。');}pendingInput.current=startInput;pendingRef.current=p;setPending(p);}
   retryAllowed.current=false;setRetryReady(false);if(!p||!validSubjectPending(p,bound)){if(p&&!p.kind&&p.body&&pendingRef.current===p)expire(p);return;}const pendingBody=p.body,requestKey=p.body.requestKey,requestHash=p.requestHash,serialized=JSON.stringify(p),actualHash=requestHash?await enrollmentRequestHash(pendingBody):null;if(t!==epoch.current||!sameScope(bound))return;
   if(pendingRef.current!==p||p.body!==pendingBody||!p.body)return;if(!validSubjectPending(p,bound)){if(!p.kind&&p.body)expire(p);return;}if(p.body.requestKey!==requestKey||p.requestHash!==requestHash||requestHash&&actualHash!==requestHash||JSON.stringify(p)!==serialized)throw Error('原请求内容无法核对，请保留原操作。');
   const marker=makeSubjectTombstone(p);
   const result=await client.current.request(p.path,{method:'POST',body:pendingBody});
   if(t!==epoch.current||!sameScope(bound))return;
   const matched=route.subjectId?validSubjectReceipt(result,marker):await matchesSubjectCreation(result,marker,pendingBody);
   if(t!==epoch.current||!sameScope(bound))return;
   if(!matched)throw Object.assign(Error('操作结果尚未确认，请继续核对。'),{unknown:true});
   committed=true;forget();if(inputEpoch.current===startInput){draftRef.current='';kindRef.current='';formRef.current=blank();setDraft('');setKind('');setForm(blank());}setNotice('操作已保存，正在核对当前状态。');if(!route.subjectId&&result.subject?.id){writer.current=null;setNotice('已建档，正在打开受试者详情。');location.assign(subjectUrl('s04',route.studyId,result.subject.id));return;}writer.current=null;if(await refresh())setNotice('已保存并核对当前状态。');else setNotice('操作已保存，但当前状态暂时无法核对。');
  }catch(e){if(t===epoch.current&&sameScope(bound)){
   if(!route.subjectId&&!committed){
    setNotice('');
    if(pendingRef.current&&(e.unknown||[408,499].includes(e.status))){
     setNotice('连接中断，正在自动核对建档结果。');
     return;
    }
    if(!retry||e.status>=400&&e.status<500)forget();
    setError(e.message||'建档未完成，请核对编号。');
    return;
   }
   if(!committed&&!retry&&!e.unknown&&![401,403].includes(e.status))forget();setError(committed?'操作已保存，但当前状态暂时无法核对。':retry||e.unknown?'上次操作结果尚未确认，请先核对。':e.message);}}
  finally{if(writer.current===token){writer.current=null;setBusy(false);}}
 }
 async function checkReceipt(){
  const p=pendingRef.current,bound=currentScope();if(!p||!bound||!verified||busy||writer.current||route.subjectId&&reading.current)return;const tombstone=p.kind?p:makeSubjectTombstone(p);if(!validSubjectTombstone(tombstone,bound))return;const t=++epoch.current,token=Symbol();writer.current=token;setBusy(true);retryAllowed.current=false;setRetryReady(false);
  try{
   if(tombstone.kind==='create'){
    checkedCreate.current=tombstone.requestKey;
    setError('');setNotice('正在自动核对建档结果，请勿重复提交。');
    const live=()=>t===epoch.current&&sameScope(bound)&&pendingRef.current===p;
    if(!await currentCreationIdentity(bound,t)||!live())return;
    const result=await readSubjectCreation(p,bound,live);
    if(!live())return;
    setNotice('');
    if(result.status==='denied'){
     clear();setError('当前账号无权核对建档结果，请重新确认登录与权限。');
     if(result.httpStatus===401)window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));
     return;
    }
    if(result.status==='confirmed'){
     forget();draftRef.current='';setDraft('');writer.current=null;
     setNotice('已核对建档成功，正在打开受试者详情。');
     location.assign(subjectUrl('s04',route.studyId,result.subject.id));
     return;
    }
    const allowed=result.status==='missing'&&!p.kind&&validSubjectPending(p,bound);
    retryAllowed.current=allowed;setRetryReady(allowed);
    setError(allowed?'暂未查到建档结果。编号已保留，可继续核对或按原请求重试。'
     :p.kind?'原请求已过期，请仅核对建档结果，仍未确认时请联系管理员。'
     :result.status==='mismatch'?'建档结果与原请求不一致，请保留本页并联系管理员。'
     :'暂时无法确认建档结果。编号已保留，请恢复连接后继续核对。');
    return;
   }
   const path=part+'/receipts/'+encodeURIComponent(tombstone.requestKey)+(tombstone.requestHash?'?'+new URLSearchParams({action:tombstone.kind==='events'?'record':'enroll',requestHash:tombstone.requestHash}):'');const response=await fetch('/api'+path,{credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000),headers:{Accept:'application/json'}});if(t!==epoch.current||!sameScope(bound))return;if(response.status===404){const allowed=!p.kind&&validSubjectPending(p,bound);retryAllowed.current=allowed;setRetryReady(allowed);setError('暂未查到上次结果，请继续核对；尚不能认定未执行。');return;}if([401,403].includes(response.status)){clear();setError('当前账号无权核对上次结果。');return;}if(!response.ok)throw Error('暂时无法核对上次结果，请稍后重试。');const result=await response.json();if(t!==epoch.current||!sameScope(bound))return;if(!validSubjectReceipt(result,tombstone))throw Error('原操作证据尚不能确认，请保留原记录继续核对。');const resetInputs=pendingInput.current!==null&&pendingInput.current===inputEpoch.current;forget();if(resetInputs){formRef.current=blank();kindRef.current='';formBase.current=null;draftRef.current='';setForm(blank());setKind('');setDraft('');}writer.current=null;setNotice('已核对原操作结果。');if(!await refresh())setError('已查到原回执，但当前状态暂时无法核对。');
  }catch(e){if(t===epoch.current&&sameScope(bound)){if(!route.subjectId)setNotice('');setError(e.message||'暂时无法核对上次结果。');}}finally{if(writer.current===token){writer.current=null;setBusy(false);}}
 }
 function record(){try{const snapshot=state.current?.participation;if(formBase.current&&(formBase.current.id!==snapshot?.policy?.id||formBase.current.hash!==snapshot?.policy?.contentHash))throw Error('研究政策已变化，当前输入已保留，请核对最新政策。');if(!snapshot?.policy||!form.evidence.trim()||!form.effectiveAt)throw Error('请填写有效日期和依据。');const date=enrollmentDecisionDate(form.effectiveAt);if(!date||date.getTime()>Date.now())throw Error('请填写有效的决定日期。');const section=snapshot.policy.sections?.[({screening:'screening',research_consent:'researchConsent',data_use_consent:'dataUse'})[kind]],decision=kind==='exit'?'exited':form.decision;if(!decision)throw Error('请选择决定。');const event={kind,decision,effectiveAt:date.toISOString(),evidence:form.evidence.trim(),...(form.reason.trim()?{reason:form.reason.trim()}:{}),...(kind==='screening'&&decision!=='not_applicable'?{method:'manual'}:{}),...(['research_consent','data_use_consent'].includes(kind)&&decision==='granted'?{signer:form.signer.trim(),...(kind==='research_consent'?{textVersion:section?.rules?.textVersion}:{scope:section?.rules?.scope})}:{})};if(['failed','withdrawn','not_applicable','exited'].includes(decision)&&!event.reason)throw Error('请填写原因。');if(decision==='granted'&&(!event.signer||!(event.textVersion||event.scope)))throw Error('请填写签署主体并核对固定政策。');const body={expectedPolicyVersionId:snapshot.policy.id,expectedPolicyHash:snapshot.policy.contentHash,expectedLastEventId:formBase.current?formBase.current.lastEventId:snapshot.events.at(-1)?.id??null,event};if(['withdrawn','exited'].includes(decision))(()=>{const c={body,path:part+'/events',trigger:document.activeElement,scope:currentScope(),inputEpoch:inputEpoch.current,kind};confirmCurrent.current=c;setConfirm(c);})();else void send(part+'/events',body);}catch(e){setError(e.message);}}
 const disabled=!verified||busy||!!pending||!!flow.busy||!!flow.hasIntent||!!flow.dirty,cap=participation?.capabilities??{},can=data?.capabilities??{},selectedSection=participation?.policy?.sections?.[({screening:'screening',research_consent:'researchConsent',data_use_consent:'dataUse'})[kind]];
 if(!route)return <main className="platform-main execution-preparation rh-formal-subjects"><p role="alert">{invalid}</p><a href="/pages/p01/">返回我的工作台</a></main>;
 const safety=hash==='safety'&&verified&&can.canReadSafety;
 const pickSafety=pageId==='s03'&&hash==='select-safety'&&can.canReadSafety&&can.canExecute;
 const showCreate=pageId==='s03'&&can.canCreate&&!selecting&&!safety&&!pickSafety;
 const inlineFeedback=showCreate&&data;
 const rows=data?.items??[],visits=data?.visits??[];
 const eligible=x=>x.enrollment?.enrolledAt&&['enrolled','grouped','in_progress'].includes(x.enrollment.status);
 const visible=pickSafety?rows.filter(eligible):rows;
 const enrolled=data?.enrollment,done=visits.filter(v=>v.status==='completed').length;
 const upcoming=visits.filter(v=>!['completed','cancelled'].includes(v.status)).sort((a,b)=>(a.targetDate||'9999').localeCompare(b.targetDate||'9999'))[0];
 const expanded=openedVisit===undefined?visits.filter(x=>['completed','in_progress'].includes(x.status)).at(-1)?.id:openedVisit;
 const sections=[['overview','概览'],['enrollment','入组记录'],['profile','受试者档案'],['visits','访视与量表'],['subject-data','文件资料'],...(can.canReadSafety?[['safety','不良事件']]:[])];
 const tab=sections.find(([id])=>id===hash)?.[0]??'overview';
 const identity=actor.current+':'+version.current;
 const safetyPage=verified&&safety&&<SubjectSafety key={identity} client={mediaClient.current} identity={identity} studyId={route.studyId} subject={data.subject} enrollment={enrolled} onDirty={(dirty,pending)=>{safetyDirty.current=dirty;setSafetyPending(!!pending);}}/>;
 const originVisit=route.returnVisitId&&visits.find(x=>x.id===route.returnVisitId);
 const top=verified&&data&&<SubjectNavigation studyId={route.studyId} visitId={originVisit?.id} subjectId={data.subject?.id} capabilities={can} title={data.studyTitle} active={safety||pickSafety?'safety':selecting||tab==='enrollment'?'enrollment':tab==='visits'?'follow':'list'}/>;

 const feedback=<>{error&&<p role="alert" className="ep-error">{error}</p>}{notice&&<p role="status">{notice}</p>}{!verified&&actor.current&&<Button disabled={busy} onClick={()=>void refresh()}>重新核对</Button>}{pending&&(!inlineFeedback||!busy)&&<Button disabled={busy||!verified} onClick={()=>void checkReceipt()}>核对上次操作结果</Button>}{pending&&retryReady&&<Button disabled={busy||!verified} onClick={()=>void send(null,null,true)}>按原请求重试</Button>}</>;
 return <main ref={host} className="platform-main execution-preparation rh-formal-subjects">
 <div className="wf-content ep-content">
  {top}
  <StudySimulationNotice studyId={route.studyId} verified={verified} actor={actor.current}/>
  {!inlineFeedback&&feedback}
  {!verified&&!error&&<p role="status">正在读取受试者信息…</p>}
  {verified&&data&&pageId==='s03'&&(safety?safetyPage:
   <section id="study-data" tabIndex={-1} aria-label="当前研究的受试者数据">
    <Card title={pickSafety?'选择受试者登记事件':selecting?'选择受试者核对入组':'受试者列表'}>
     <div className="sw-tools"><form onSubmit={e=>{e.preventDefault();currentQuery.current=query;void refresh();}}><label className="ep-label">受试者编号<input aria-label="受试者编号搜索" value={query} onChange={e=>setQuery(e.target.value)} /></label><Button type="submit" disabled={busy||!!pending}>搜索</Button></form>{showCreate&&<form onSubmit={e=>{e.preventDefault();void send(base,{subjectId:draft.trim()});}}><label className="ep-label">新受试者编号<input aria-label="新受试者编号" readOnly={busy||!!pending} value={draft} onChange={e=>{inputEpoch.current++;draftRef.current=e.target.value;setDraft(e.target.value);}} /></label><Button primary type="submit" disabled={disabled||!draft.trim()}>建档</Button></form>}</div>
     {inlineFeedback&&feedback}
     {visible.length>0&&<p className="sw-meta">{data.nextCursor?'已加载':'共'} {visible.length} 人{!pickSafety&&visible.every(x=>Object.hasOwn(x,'enrollment'))&&<> · 已入组 {visible.filter(x=>x.enrollment?.enrolledAt).length} 人 · 待入组 {visible.filter(x=>!x.enrollment?.enrolledAt).length} 人</>}</p>}
     <ul className="sw-rows">{visible.map(x=>{
      const url=subjectUrl('s04',route.studyId,x.id);
      const target=url+(pickSafety?'#safety':selecting?'#enrollment':'');
      return <li key={x.id} className="subject-row">
       <a href={target}>{x.subjectId}</a>
       {Object.hasOwn(x,'enrollment')&&<span>{x.enrollment?status[x.enrollment.status]||'状态待核对':'尚未入组'}</span>}
       {selecting||pickSafety?<a href={target}>{pickSafety?'登记事件':x.enrollment?.enrolledAt?'查看入组记录':'核对入组'}</a>:
        <a className="study-data-link" aria-label={x.subjectId+' · 查看数据'} href={subjectDataHref(route.studyId,x.id)}>查看数据</a>}
      </li>;
     })}</ul>
     {!visible.length&&<p>{pickSafety?'当前列表没有执行期的受试者。':'没有找到受试者。'}</p>}
     {data.nextCursor&&<Button disabled={disabled} onClick={more}>读取更多</Button>}
    </Card>
   </section>)}
  {verified&&data&&pageId==='s04'&&<>
   <Card title="受试者概况">
    <div className="sw-summary"><strong>{data.subject.subjectId}</strong>
     <span>{syncingEnrollment?'入组已确认，正在读取访视安排…':enrolled?status[enrolled.status]||'状态待核对':'尚未入组'}</span>
     {enrolled?.enrolledAt&&<span>{formatDueVisitDate(enrolled.enrolledAt)} 入组</span>}
     {originVisit&&can.canExecute&&<a href={captureUrl('s09',route.studyId,{visitId:originVisit.id})}>返回访视 · {originVisit.visitPlan.name}</a>}
     {!!visits.length&&<span>已完成 {done}/{visits.length} 次访视</span>}
    </div>
    <nav className="subject-detail-nav" aria-label="受试者详情">
     {sections.map(([id,name])=><a key={id} href={'#'+id} aria-current={tab===id?'page':undefined}>{name}</a>)}
    </nav>
    {tab==='overview'&&<>
     {participation?.protocol&&<p>方案 · {participation.protocol.title}（第 {participation.protocol.versionNumber} 版）</p>}
     {upcoming&&eligible(data)&&<p>下一次访视 · {upcoming.visitPlan.name} · {formatDueVisitDate(upcoming.targetDate)} <a href={captureUrl('s09',route.studyId,{visitId:upcoming.id})}>查看安排</a></p>}
     {!syncingEnrollment&&!enrolled&&can.canExecute&&<a href="#enrollment">核对筛选与同意，办理入组</a>}
     {data.needsActivation&&<p>尚无启用方案，请先在研究概览核对执行准备。</p>}
    </>}
   </Card>
   {(tab==='overview'||tab==='visits')&&<Card title="随访时间线">
    {visits.length?<ul className="sw-rows">{visits.map(x=><li key={x.id} className="subject-row">
     <strong>{x.visitPlan.name}</strong><span>{status[x.status]||'状态待核对'}</span>
     <span>{x.targetDate?formatDueVisitDate(x.targetDate):'等待安排'}</span>
     {tab==='visits'&&x.windowStart&&x.windowEnd&&<span>窗口 {formatDueVisitDate(x.windowStart)} 至 {formatDueVisitDate(x.windowEnd)}</span>}
     {tab==='visits'&&can.canExecute&&['completed','in_progress'].includes(x.status)&&
      <Button aria-expanded={expanded===x.id} onClick={()=>setOpenedVisit(expanded===x.id?null:x.id)}>{expanded===x.id?'收起表单':'展开表单'}</Button>}
     <a href={captureUrl('s09',route.studyId,{visitId:x.id})}>{x.status==='completed'?'回看访视与量表':'查看访视'}</a>
     {tab==='visits'&&can.canExecute&&['completed','in_progress'].includes(x.status)&&expanded===x.id&&
      <SubjectVisitForms key={identity+':'+x.id} client={mediaClient.current} identity={identity} studyId={route.studyId} subjectId={route.subjectId} visitId={x.id}/>}
    </li>)}</ul>:<p>{syncingEnrollment?'正在读取访视安排…':enrolled?'尚无可查看的访视。':'入组后按方案安排访视。'}</p>}
   </Card>}
   <div hidden={tab!=='enrollment'}>
   <section id="enrollment" tabIndex={-1}><Card title="筛选、同意与入组">{verified&&participation?.enrollment&&<StudyCenterAttribution key={actor.current+':'+version.current+':'+route.subjectId} studyId={route.studyId} view={participation} disabled={disabled||!!kind} request={client.current.request} onRefresh={()=>refresh(true)}/>}<EnrollmentCheck studyId={route.studyId} subjectId={route.subjectId} identity={{accountId:actor.current,authVersion:version.current}} view={participation} enabled={verified&&can.canExecute&&!!participation} accessDenied={verified&&can.canExecute===false} blocked={busy||!!pending||!!kind} onState={handleFlow} onChanged={syncParticipation} onAccessLost={e=>{clear();setError(e.message);}}/>{participation?<>{!syncingEnrollment&&!flow.hasIntent&&!flow.busy&&can.canExecute&&eligible(data)&&upcoming&&
    <p className="ep-actions"><a href={captureUrl('s09',route.studyId,{visitId:upcoming.id})}>查看访视 · {upcoming.visitPlan.name}</a></p>}
    {!syncingEnrollment&&!data.enrollment&&participation.eligibility.issues?.length>0&&<ul>{participation.eligibility.issues.map((issue,i)=><li key={i}>{participationIssueLabel(issue)}</li>)}</ul>}<ul>{(participation.events||[]).map((e,i)=><li key={e.id||i}>{label[e.kind]||'参与记录'}：{decisions[e.decision]||'待核对'} · {formatDueVisitDate(e.effectiveAt)} · 依据：{e.evidence}{e.reason?' · 原因：'+e.reason:''}{e.signer?' · 签署主体：'+e.signer:''}{e.textVersion?' · 同意文本版本：'+e.textVersion:''}{e.scope?' · 用途范围：'+e.scope:''}<details><summary>记录详情</summary><p>录入账号：{e.recordedBy||'已记录'} · 录入时间：{e.recordedAt||'已记录'}</p></details></li>)}</ul><div className="ep-actions"><details><summary>单项记录与更正</summary>{[['screening','canRecordScreening'],['research_consent','canRecordResearchConsent'],['data_use_consent','canRecordDataUseConsent']].map(([k,c])=>cap[c]&&<Button key={k} primary={false} disabled={disabled} onClick={()=>choose(k)}>记录{label[k]}</Button>)}</details>{[['research_consent','canWithdrawResearchConsent'],['data_use_consent','canWithdrawDataUseConsent'],['exit','canExit']].map(([k,c])=>cap[c]&&<Button key={c} disabled={disabled} onClick={()=>{choose(k);const d=k==='exit'?'exited':'withdrawn';formRef.current={...blank(),decision:d};setForm(formRef.current);}}>{k==='exit'?'退出研究':'撤回'+label[k]}</Button>)}</div>{Object.keys(participation.disableReasons||{}).length>0&&<details><summary>查看操作条件</summary><ul>{Object.values(participation.disableReasons).map((reason,i)=><li key={i}>{reason}</li>)}</ul></details>}{kind&&<div><h3>{label[kind]}</h3>{selectedSection&&<p>当前政策：{selectedSection.source||'依据待核对'}{selectedSection.rules?.criteria?' · 筛选依据：'+selectedSection.rules.criteria:''}{selectedSection.rules?.textVersion?' · 同意文本版本：'+selectedSection.rules.textVersion:''}{selectedSection.rules?.scope?' · 用途范围：'+selectedSection.rules.scope:''}{selectedSection.status==='not_applicable'?' · 不适用依据：'+selectedSection.reason:''}</p>}{kind!=='exit'&&!['withdrawn'].includes(form.decision)&&<label className="ep-label">决定<select aria-label="决定" value={form.decision} onChange={e=>updateForm('decision',e.target.value)}><option value="">请选择</option>{selectedSection?.status==='not_applicable'?<option value="not_applicable">不适用</option>:kind==='screening'?<><option value="passed">合格</option><option value="failed">不合格</option></>:<option value="granted">已同意</option>}</select></label>}{form.decision==='granted'&&<label className="ep-label">签署主体<input aria-label="签署主体" value={form.signer} onChange={e=>updateForm('signer',e.target.value)}/></label>}<label className="ep-label">决定日期<input aria-label="决定日期" type="date" value={form.effectiveAt} onChange={e=>updateForm('effectiveAt',e.target.value)}/></label><label className="ep-label">依据<textarea aria-label="依据" value={form.evidence} onChange={e=>updateForm('evidence',e.target.value)}/></label>{['failed','withdrawn','not_applicable','exited'].includes(form.decision)&&<label className="ep-label">原因<textarea aria-label="原因" value={form.reason} onChange={e=>updateForm('reason',e.target.value)}/></label>}<Button primary disabled={disabled} onClick={record}>保存记录</Button><Button disabled={busy||!!pending} onClick={()=>choose('')}>取消</Button></div>}</>:verified&&data.needsActivation?<p role="status">已建档，研究方案尚未启用。请在<a href={'/pages/s01/?'+new URLSearchParams({researchStudy:'1',studyId:route.studyId})}>研究概览</a>核对方案审批和启用状态，再回到本档案办理入组。</p>:<p>当前参与状态暂不可用。</p>}</Card></section>
   </div>
   {(tab==='subject-data'||tab==='profile')&&<Card title={tab==='profile'?'受试者档案':'文件资料'}>
    {tab==='subject-data'&&<>
     <h3>已归档资料</h3>
     <RegisteredMediaList client={mediaClient.current} identity={identity} studyId={route.studyId} subjectId={route.subjectId} enabled={verified} compact/>
     <div className="ep-actions">{visits.filter(x=>['completed','in_progress'].includes(x.status)).map(x=><a key={x.id} href={captureUrl('s09',route.studyId,{visitId:x.id})+'#capture-files'}>{x.visitPlan.name} · 查看访视原件</a>)}</div>
    </>}
    <SubjectDataPanel mode={tab} client={mediaClient.current} identity={identity} studyId={route.studyId} subjectId={route.subjectId} enabled={verified} visits={visits}/>
   </Card>}
   {safetyPage}
  </>}
  {confirm&&<ConfirmDialog title={confirm.kind==='exit'?'确认退出研究？':'确认撤回同意？'} confirmLabel="确认" returnFocus={confirm.trigger} fallbackFocus={host.current} onCancel={()=>{if(confirmCurrent.current===confirm)closeConfirm();}} onConfirm={()=>{const c=confirm;if(confirmCurrent.current!==c)return;if(!sameScope(c.scope)){closeConfirm();return;}closeConfirm();if(inputEpoch.current!==c.inputEpoch){setError('输入已变化，请重新核对后确认。');return;}void send(c.path,c.body);}}><p>{confirm.kind==='exit'?'退出后保留已有历史，后续参与按当前研究政策处理。':'撤回将限制相应后续参与或数据使用，已有历史保留。'}请确认依据与原因。</p></ConfirmDialog>}{leave&&<ConfirmDialog title="离开前保留修改" confirmLabel="放弃修改并离开" confirmDisabled={safetyPending||!!pending||busy||!!flow.pending||!!flow.inFlight} returnFocus={leave.trigger} fallbackFocus={host.current} onCancel={()=>setLeave(null)} onConfirm={()=>{
 leaving.current=true;
 const dest=new URL(leave.url);
 if(dest.pathname===location.pathname&&dest.search===location.search){
  setLeave(null);draftRef.current='';setDraft('');choose('');safetyDirty.current=false;
  history.replaceState(null,'',dest.href);setHash(dest.hash.slice(1));location.reload();
 }else location.assign(dest.href);
 }}><p>未保存输入将被放弃。上次结果未确认时，请先核对。</p></ConfirmDialog>}</div></main>;
}
