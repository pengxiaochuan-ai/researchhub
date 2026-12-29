import useReleaseGuard,{rememberRelease,clearRelease} from './useReleaseGuard.js';
import {useEffect,useRef,useState} from 'react';
import {getPlatformUser} from '../../src/platform-user.js';
import {createCaptureClient,sameValue} from '../../src/formal-capture-session.js';
import {analysisReleaseChoice,analysisBase,analysisUrl,validAnalysisMarker,analysisCommandPath,analysisReceiptPath,validAnalysisResult,validAnalysisPage,validAnalysisPlan,validAnalysisPreview,validAnalysisSnapshot} from '../../src/formal-analysis-session.js';
const sensitive=e=>[401,403].includes(e.status)||['PARTICIPATION_CAPTURE_BLOCKED','PROTOCOL_BINDING_CHANGED','FORM_ASSIGNMENT_CHANGED','ANALYSIS_USE_POLICY_UNAVAILABLE','ANALYSIS_SUBJECT_UNAVAILABLE','ANALYSIS_ENROLLMENT_UNAVAILABLE'].includes(e.code);
export default function useFormalAnalysis(route,analysisStartLock){
 const [view,setView]=useState(null),[busy,setBusy]=useState(false),[verified,setVerified]=useState(false),[pending,setPending]=useState(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[revision,setRevision]=useState(0);
 const refresh=useRef(null);
 const actor=useRef(null),authVersion=useRef(null),epoch=useRef(0),reader=useRef(null),writer=useRef(null),client=useRef(null),current=useRef(null),marker=useRef(null),memory=useRef(null),restored=useRef(false),selection=useRef({planId:route?.planId,snapshotId:route?.snapshotId}),wantPreview=useRef(false);
 const base=route?analysisBase(route.studyId):'',key=id=>'rh-analysis-pending:'+id+':'+route.studyId,scope=()=>({actor:actor.current,authVersion:authVersion.current,studyId:route?.studyId});
 function forget(){clearRelease(marker.current);if(actor.current&&route)try{sessionStorage.removeItem(key(actor.current));}catch{}marker.current=null;memory.current=null;setPending(null);}
 function reset(message='',identity=false){epoch.current++;client.current?.invalidate();forget();reader.current=null;writer.current=null;current.current=null;setView(null);setVerified(false);setBusy(false);setError(message);setNotice('');setRevision(x=>x+1);wantPreview.current=false;if(identity){actor.current=null;authVersion.current=null;restored.current=false;}}
 if(!client.current)client.current=createCaptureClient({onAccessLost:e=>{reset(e.message,e.status===401);if(e.status===401)window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));}});
 async function readPlans(limit=20){
  const page=await client.current.request(base+'/plans?limit='+limit);
  if(!validAnalysisPage(page,route.studyId))throw Error('分析计划列表暂不可核对，请重新读取。');
  return page;
 }
 function canOpenOnlyPlan(page,config){
  if(location.hash==='#feature-pairs'||page.items.length!==1||page.nextCursor||route.rawSubjectId||route.jobId||route.snapshotId||route.runGroupId||marker.current||analysisStartLock?.inFlight)return false;
  const current=config.protocols.filter(p=>p.status==='executing');
  if(current.length!==1||current[0].id!==page.items[0].definition.protocolVersionId)return false;
  // Recovery owns its original URL. Never choose a new target under an outstanding operation.
  try{return !sessionStorage.getItem(key(actor.current))&&!sessionStorage.getItem('rh-analysis-job:v2:'+actor.current+':'+authVersion.current+':'+route.studyId);}
  catch{return false;}
 }
 async function readView({quiet=false,choose=false,planId}={}){
  const config=quiet&&current.current?.configuration?current.current.configuration:await client.current.request('/research-studies/'+route.studyId+'/configuration');
  if(config?.study?.id!==route.studyId||!Array.isArray(config.protocols)||!Array.isArray(config.forms))throw Error('研究和固定字段暂不可核对，请重新读取。');
  const ids=planId?{planId}:selection.current,value={configuration:config,...(quiet&&current.current?.sourceError?{sourceError:current.current.sourceError}:{})};
  if(!ids.planId){
   const page=await readPlans(quiet?1:20);
   value.plans=quiet&&current.current?.plans?{...current.current.plans,capabilities:page.capabilities,subjectAccess:page.subjectAccess}:page;
   if(!choose||!canOpenOnlyPlan(page,config))return value;
   planId=page.items[0].planId;
  }else if(current.current?.plans&&!marker.current){
   value.plans=current.current.plans;
  }
  const target=planId??ids.planId;
  if(target){const plan=await client.current.request(base+'/plans/'+target+'?limit=20');if(!validAnalysisPlan(plan,route.studyId,target))throw Error('分析计划来源暂不可核对，请重新读取。');value.plan=quiet&&current.current?.plan?.planId===plan.planId&&current.current.plan.contentHash===plan.contentHash?{...plan,snapshots:current.current.plan.snapshots,nextSnapshotsCursor:current.current.plan.nextSnapshotsCursor}:plan;
   if(ids.snapshotId||!planId&&wantPreview.current&&plan.review?.decision==='approved')try{
    if(ids.snapshotId){value.snapshot=await client.current.request(base+'/snapshots/'+ids.snapshotId);if(!validAnalysisSnapshot(value.snapshot,plan,ids.snapshotId))throw Error('快照与当前分析计划不匹配，请从计划重新进入。');}
    else {value.preview=await client.current.request(base+'/plans/'+ids.planId+'/preview');if(!validAnalysisPreview(value.preview,plan))throw Error('当前分析来源暂不可核对，请重新读取。');if(quiet&&current.current?.preview&&current.current.preview.manifestHash!==value.preview.manifestHash)throw Error('分析来源已有变化，请重新核对原值与放行条件。');}delete value.sourceError;
   }catch(e){if(e.stale||sensitive(e))throw e;delete value.preview;delete value.snapshot;value.sourceError=e.message;wantPreview.current=false;}
   if(!planId&&plan.review?.decision!=='approved'&&current.current?.preview){wantPreview.current=false;value.sourceError='分析计划批准已有变化，请先核对当前审批。';}
  }
  return value;
 }
 async function load({quiet=false,resetInput=false,planId}={}){
  if(!route||!actor.current||writer.current||reader.current)return false;const token=++epoch.current,r=Symbol();reader.current=r;if(!quiet)setBusy(true);
  try{const me=await client.current.request('/auth/me');if(token!==epoch.current)return false;if(me.accountId!==actor.current||!Number.isSafeInteger(me.authVersion)||authVersion.current!==null&&authVersion.current!==me.authVersion){reset('登录状态已变化，请重新核对。',true);window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));return false;}authVersion.current=me.authVersion;
   const next=await readView({quiet,planId,choose:!quiet&&!current.current});if(token!==epoch.current)return false;
   if(next.plan&&next.plan.planId!==selection.current.planId){
    selection.current={planId:next.plan.planId,snapshotId:null};
    wantPreview.current=false;setNotice('');
    history.replaceState(null,'',analysisUrl(route.studyId,{planId:next.plan.planId}));
   }
   current.current=next;setView(old=>sameValue(old,next)?old:next);setVerified(true);if(!marker.current)setError('');
   if(!restored.current){restored.current=true;let p;try{p=JSON.parse(sessionStorage.getItem(key(actor.current))||'null');}catch{}if(validAnalysisMarker(p,scope())){marker.current=p;setPending(p);setError('上次操作结果尚未确认，请先核对。');}else if(p)forget();}
   if(resetInput)setRevision(x=>x+1);return true;
  }catch(e){if(token===epoch.current&&!e.stale){if(sensitive(e)){reset(e.message);return false;}setVerified(false);setError(e.message);if(e.status===404){current.current=null;setView(null);}else if(current.current){current.current={...current.current,preview:null,snapshot:null};setView(current.current);}}return false;}
  finally{if(reader.current===r){reader.current=null;if(!quiet)setBusy(false);}}
 }
 useEffect(()=>{if(!route)return;const identity=e=>{const u=e.detail??getPlatformUser(),id=u.authenticated&&u.id?u.id:null;if(id===actor.current&&(u.authVersion===undefined||authVersion.current===null||u.authVersion===authVersion.current))return;reset('',true);actor.current=id;if(id)void load();else setError('请登录后继续。');};identity({detail:getPlatformUser()});window.addEventListener('qiyan:user-change',identity);const check=()=>{
  if(document.visibilityState!=='visible'||reader.current||writer.current||releaseSync.checking.current||analysisStartLock?.inFlight)return;
  const read=load({quiet:true});refresh.current=read;
  void read.finally(()=>{if(refresh.current===read)refresh.current=null;});
 };window.addEventListener('focus',check);document.addEventListener('visibilitychange',check);const timer=setInterval(check,10000);return()=>{epoch.current++;client.current.invalidate();clearInterval(timer);window.removeEventListener('qiyan:user-change',identity);window.removeEventListener('focus',check);document.removeEventListener('visibilitychange',check);};},[route?.studyId]);
 useEffect(()=>{if(!pending)return;const timer=setInterval(()=>{if(memory.current&&Date.now()-memory.current.at>=900000){memory.current=null;setRevision(x=>x+1);}},1000);return()=>clearInterval(timer);},[pending]);
 async function acknowledged(p,result){
  const checked=await client.current.request(analysisReceiptPath(p));if(!validAnalysisResult(checked,p)||['planId','snapshotId','reviewId','contentHash','manifestHash','qualityGateId','qualityGateVersion','sequence','decision'].some(k=>result[k]!==checked[k]))throw Object.assign(Error('上次结果与原操作不一致，请保留核对记录。'),{unknown:true});
  selection.current={planId:checked.planId,snapshotId:p.action==='release'?checked.snapshotId:null};wantPreview.current=false;
  if(marker.current!==p)return false;
  const next=await readView();if(marker.current!==p||(p.action==='release'&&releaseSync.leaving.current))return false;if(p.action==='release'&&(!next.snapshot||next.snapshot.basis.manifestHash!==checked.manifestHash||next.snapshot.basis.qualityGateId!==checked.qualityGateId))throw Error('快照已保存，但当前状态暂不可核对，请核对上次结果。');current.current=next;setView(next);setVerified(true);forget();setRevision(x=>x+1);history.replaceState(null,'',analysisUrl(route.studyId,selection.current));if(p.action==='release')releaseSync.notify();setNotice(p.action==='submit'?'分析计划已提交，请核对并审批。':p.action==='review'?'审批记录已保存，当前状态已重新核对。':'快照已放行，当前来源与使用条件已核对。');return checked;
 }
 async function send(action,body){
  if(analysisStartLock?.current||!verified||pending||writer.current||!actor.current)return false;if(reader.current){setError('正在核对当前权限，输入仍保留，请稍后再次确认。');return false;}const p={...scope(),action,planId:action==='submit'?null:current.current?.plan?.planId,requestKey:crypto.randomUUID()};if(!validAnalysisMarker(p,scope()))return false;
  try{if(action==='release')rememberRelease(p,body.previewHash);sessionStorage.setItem(key(actor.current),JSON.stringify(p));}catch{setError('无法保留操作核对记录，请检查浏览器存储。');return false;}
  marker.current=p;memory.current={at:Date.now(),body:structuredClone(body)};setPending(p);const token=++epoch.current,w=Symbol();writer.current=w;setBusy(true);setError('');setNotice('');let saved=false;
  try{const result=await client.current.request(analysisCommandPath(p),{method:'POST',body:{requestKey:p.requestKey,...body}});if(token!==epoch.current)return false;if(!validAnalysisResult(result,p))throw Object.assign(Error('未能确认操作结果，请核对。'),{unknown:true});saved=true;memory.current=null;return await acknowledged(p,result);
  }catch(e){if(token===epoch.current&&!e.stale){if(sensitive(e)){reset(e.message);return false;}if(!saved&&!e.unknown)forget();setVerified(false);if(current.current){current.current={...current.current,preview:null,snapshot:null};setView(current.current);}setError(saved?'操作已保存，但当前状态尚未核对，请核对上次结果。':e.unknown?'上次操作结果尚未确认，请先核对，不能重复提交。':e.message);}return false;}
  finally{if(writer.current===w){writer.current=null;setBusy(false);}}
 }
 async function recover(){if(!marker.current||(!verified&&marker.current.action!=='release')||reader.current||writer.current)return false;const p=marker.current,token=++epoch.current,w=Symbol();writer.current=w;setBusy(true);setError('');try{
   if(p.action==='release'){
    const me=await client.current.request('/auth/me');
    if(token!==epoch.current||marker.current!==p)return false;
    if(me.accountId!==p.actor||me.authVersion!==p.authVersion){reset('登录身份已变化，请重新进入。',true);return false;}
   }
   const result=await client.current.request(analysisReceiptPath(p));if(token!==epoch.current)return false;if(!validAnalysisResult(result,p))throw Error('原操作结果尚不可确认，请保留核对记录。');return await acknowledged(p,result);}catch(e){if(token===epoch.current&&!e.stale){if(sensitive(e)){reset(e.message);return false;}
   if(p.action==='release'&&e.status===404&&e.code==='ANALYSIS_RECEIPT_NOT_FOUND'){
    try{
     const match=await releaseSync.findPeer(p);
     if(token!==epoch.current||marker.current!==p)return false;
     if(match){forget();adopt(match);return true;}
    }catch(problem){if(token===epoch.current&&!problem.stale)setError(problem.message);return false;}
   }
   setError(e.status===404?'尚未查到原操作结果，核对标记仍保留；请稍后再核对，不要重复提交。':e.message);}return false;}finally{if(writer.current===w){writer.current=null;setBusy(false);}}}
 function selectPlan(planId){
  if(!verified||pending||reader.current||writer.current||analysisStartLock?.current||
     !current.current?.plans?.items.some(item=>item.planId===planId))return false;
  void load({planId,resetInput:true});
  return true;
 }
 async function openDirectory(){
  if(!verified||pending||reader.current||writer.current||current.current?.plans)return;
  const token=++epoch.current,r=Symbol();reader.current=r;setBusy(true);
  try{
   const page=await readPlans();
   if(token!==epoch.current)return;
   current.current={...current.current,plans:page};setView(current.current);setError('');
  }catch(e){if(token===epoch.current&&!e.stale){if(sensitive(e))reset(e.message);else setError(e.message);}}
  finally{if(reader.current===r){reader.current=null;setBusy(false);}}
 }
 async function preview(){
  if(!verified||pending||writer.current)return false;
  if(reader.current){setNotice('正在核对当前计划，请稍后重试。');return false;}
  const choice=analysisReleaseChoice(current.current?.plan);
  if(choice){
   if(choice.message)return false;
   selection.current={planId:current.current.plan.planId,snapshotId:selection.current.snapshotId??choice.snapshotId};
   wantPreview.current=false;
   setNotice('');
   history.replaceState(null,'',analysisUrl(route.studyId,selection.current));
   return load();
  }
  setNotice('');wantPreview.current=true;selection.current.snapshotId=null;history.replaceState(null,'',analysisUrl(route.studyId,{planId:selection.current.planId}));return load();}
 async function more(kind){if(!verified||pending||reader.current||writer.current)return;const previous=current.current,detail=kind==='snapshots',cursor=detail?previous.plan.nextSnapshotsCursor:previous.plans.nextCursor;if(!cursor)return;const token=++epoch.current,r=Symbol();reader.current=r;setBusy(true);setError('');try{const value=await client.current.request(base+'/plans'+(detail?'/'+previous.plan.planId:'')+'?'+new URLSearchParams({limit:'20',cursor}));if(token!==epoch.current)return;const prior=detail?previous.plan.snapshots:previous.plans.items,rows=detail?value.snapshots:value.items,next=detail?value.nextSnapshotsCursor:value.nextCursor;if(!(detail?validAnalysisPlan(value,route.studyId,previous.plan.planId)&&value.contentHash===previous.plan.contentHash:validAnalysisPage(value,route.studyId))||!rows.length||next===cursor||rows.some(p=>prior.some(q=>(detail?q.snapshotId:q.planId)===(detail?p.snapshotId:p.planId))))throw Error('列表已有变化，请重新读取当前计划。');const v=detail?{...previous,plan:{...value,snapshots:[...prior,...rows]}}:{...previous,plans:{...value,items:[...prior,...rows]}};current.current=v;setView(v);}catch(e){if(token===epoch.current&&!e.stale)setError(e.message);}finally{if(reader.current===r){reader.current=null;setBusy(false);}}}
 const releaseSync=useReleaseGuard({
  branch:'ordinary',refresh,actor:actor.current,authVersion:authVersion.current,plan:view?.plan,preview:view?.preview,
  pending,busy,verified,isRelease:pending?.action==='release',recover,setError,
  skip:()=>!!(marker.current||reader.current||writer.current||analysisStartLock?.inFlight||!current.current?.preview),
  request:path=>client.current.request(path),
  adopt
 });
 function adopt({plan,snapshot}){
   selection.current={planId:plan.planId,snapshotId:snapshot.basis.snapshotId};wantPreview.current=false;
   current.current={...current.current,plan,snapshot,preview:null};setView(current.current);setError('');
   setVerified(true);history.replaceState(null,'',analysisUrl(route.studyId,selection.current));
   setNotice('已核对同一来源的放行快照，无需再次放行。');
 }
 return {authVersion:authVersion.current,openDirectory,selectPlan,releaseSync,view,busy,verified,pending,error,notice:releaseSync.validating?'正在核对当前来源和已有放行记录，请勿重复操作。':notice,revision,actor:actor.current,blocked:releaseSync.validating||busy||!verified||!!pending||!!analysisStartLock?.current,load,send:(action,body)=>action==='release'?releaseSync.guard(()=>send(action,body)):send(action,body),recover,preview:()=>analysisStartLock?.current?false:preview(),more,request:(...args)=>client.current.request(...args)};
}
