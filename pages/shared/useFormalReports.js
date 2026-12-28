import {validFullReportResult,verifiedFullReportDetail} from '../../src/full-study-reports-session.js';
import {useEffect,useRef,useState} from 'react';
import {getPlatformUser} from '../../src/platform-user.js';
import {createCaptureClient,sameValue} from '../../src/formal-capture-session.js';
import {archivedReportJob,isReportAccessLoss,reportsBase,reportsUrl,validReportMarker,reportCommandPath,reportReceiptPath,validReportResult,validReportList,verifiedReportDetail,verifiedReportPreview,validReportJob,canReportAction,canDownloadReportWord,verifyReportFile,DOCX_MIME} from '../../src/formal-reports-session.js';
const sensitive=isReportAccessLoss;
const stale=()=>Object.assign(Error('登录或研究范围已变化，旧请求已丢弃。'),{stale:true});
export default function useFormalReports(route,{fullStudy=false}={}){
 const [view,setView]=useState(null),[busy,setBusy]=useState(false),[verified,setVerified]=useState(false),[pending,setPending]=useState(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[revision,setRevision]=useState(0),[preparingWord,setPreparingWord]=useState(false),[wordPhase,setWordPhase]=useState('');
 const [recent,setRecent]=useState(null),catalog=useRef({visible:false,request:null});
 const profile=useRef(null),actor=useRef(null),authVersion=useRef(null),epoch=useRef(0),reader=useRef(null),writer=useRef(null),client=useRef(null),current=useRef(null),marker=useRef(null),memory=useRef(null),restored=useRef(false),downloadController=useRef(null),downloadUrl=useRef(null),selection=useRef({runId:fullStudy?route?.runGroupId:route?.runId,artifactId:route?.artifactId,jobId:route?.jobId});
 const checkResult=(value,p)=>(fullStudy||p.action==='create'&&Object.hasOwn(value??{},'runGroupId')?validFullReportResult:validReportResult)(value,p),checkDetail=(value,scope)=>(fullStudy||value?.runGroupId?verifiedFullReportDetail:verifiedReportDetail)(value,scope);
 const delivery=useRef(null),base=route?reportsBase(route.studyId):'',key=id=>'rh-reports-pending:'+id+':'+route.studyId,legacyKey=id=>'rh-full-reports-pending:'+id+':'+route.studyId,scope=()=>({actor:actor.current,authVersion:authVersion.current,studyId:route?.studyId});
 if(!client.current)client.current=createCaptureClient({requestTimeoutMs:fullStudy?600000:20000});
 function guard(token){if(token!==epoch.current||!actor.current)throw stale();}
 function revokeDownload(){downloadController.current?.abort();downloadController.current=null;if(downloadUrl.current){URL.revokeObjectURL(downloadUrl.current);downloadUrl.current=null;}}
 function savedMarkers(){if(!actor.current||!route)return[];const result=[];for(const storageKey of [key(actor.current),legacyKey(actor.current)])try{const p=JSON.parse(sessionStorage.getItem(storageKey)||'null');if(validReportMarker(p,scope()))result.push({storageKey,value:p});}catch{}return result;}
 function restoreMarker(saved){marker.current=saved.value;setPending(saved.value);}
 function forget(){for(const saved of savedMarkers())if(sameValue(saved.value,marker.current))try{sessionStorage.removeItem(saved.storageKey);}catch{}marker.current=null;memory.current=null;restored.current=false;setPending(null);}
 function stopDelivery(){delivery.current=null;setPreparingWord(false);setWordPhase('');}
 function currentDelivery(work){return delivery.current===work&&actor.current===work.actor&&authVersion.current===work.authVersion&&route?.studyId===work.studyId;}
 function safeView(message){clearRecent();const safe=current.current?{list:current.current.list,capabilities:current.current.capabilities,docxExportStatus:current.current.docxExportStatus,sourceCurrent:false,sourceError:message}:null;current.current=safe;setView(safe);setVerified(false);}
 function restrict(message,identity=false){clearRecent();profile.current=null;epoch.current++;client.current.invalidate();revokeDownload();stopDelivery();reader.current=null;writer.current=null;memory.current=null;current.current=null;setView(null);setBusy(false);setVerified(false);setError(message);setNotice('');setRevision(x=>x+1);if(identity){actor.current=null;authVersion.current=null;marker.current=null;setPending(null);restored.current=false;}}
 async function freshAuth(token){const me=await client.current.request('/auth/me');guard(token);if(me.accountId!==actor.current||!Number.isSafeInteger(me.authVersion)||authVersion.current!==null&&authVersion.current!==me.authVersion){restrict('登录状态已变化，请重新核对。',true);window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));throw stale();}authVersion.current=me.authVersion;profile.current=me;return me;}
 async function readList(){
  const list=await client.current.request(base+'/reports');
  if(!validReportList(list,route.studyId))throw Error('本研究报告列表暂不可核对。');
  return list;
 }
 function clearRecent(){catalog.current.request=null;setRecent(null);}
 function showRecent(visible){
  catalog.current.visible=visible;
  if(visible)return refreshRecent();
 }
 // The deep link authorizes its own fixed body. Never derive access to the
 // body from the recent list, or include a list read in Word delivery.
 async function refreshRecent(identityChecked=false){
  const state=catalog.current;
  if(!state.visible||state.request||!current.current?.sourceCurrent||writer.current||delivery.current)return;
  const turn=state.request=Symbol(),selected=selection.current;
  const live=()=>turn===state.request&&selected===selection.current&&!writer.current&&!delivery.current;
  try{
   if(!identityChecked)await freshAuth(epoch.current);
   if(!live())return;
   const list=await readList();
   if(!live())return;
   const report=current.current?.report,item=list.items.find(v=>v.artifactId===report?.artifactId);
   if(item&&(item.analysisState!=='current'||item.status!==report.status||item.versionNo!==report.versionNo)){
    failed(Object.assign(Error('报告或来源已变化，请重新核对。'),{status:409,code:'REPORT_SOURCE_CHANGED'}));
    return;
   }
   setRecent({list});
  }catch(e){
   if(!live()||e.stale)return;
   if(sensitive(e))failed(e);
   else setRecent({error:e.message});
  }finally{if(state.request===turn)state.request=null;}
 }
 async function readView(token){
  const ids=selection.current;
  if(!ids.artifactId&&!ids.runId){
   const list=await readList();guard(token);
   return {list,studyTitle:list.studyTitle,capabilities:list.capabilities,docxExportStatus:list.docxExportStatus,sourceCurrent:false};
  }
  const value={sourceCurrent:false};
  if(ids.artifactId){const report=await client.current.request(base+'/reports/'+ids.artifactId);guard(token);if(!await checkDetail(report,{studyId:route.studyId,artifactId:ids.artifactId,runId:ids.expectedRunId}))throw Error('固定报告与当前研究、版本或正文摘要不匹配，已停止展示。');guard(token);value.report=report;if(report.studyTitle)value.studyTitle=report.studyTitle;value.capabilities=report.capabilities;value.docxExportStatus=report.docxExportStatus;value.sourceCurrent=true;
   const existing=archivedReportJob(report,route.studyId,ids.jobId);
   if(existing)value.job=existing;
   else if(ids.jobId){if(!report.capabilities.canExport)value.jobRestricted=true;else{try{const job=await client.current.request(base+'/report-exports/'+ids.jobId);guard(token);if(!validReportJob(job,{studyId:route.studyId,artifactId:ids.artifactId,jobId:ids.jobId}))throw Object.assign(Error('所选文件任务不属于此固定报告，已停止交付。'),{jobMismatch:true});value.job=job;}catch(e){if(e.stale||sensitive(e)||e.status!==404&&!e.jobMismatch)throw e;value.jobError=e.message;}}}
  }else if(ids.runId){const selector=fullStudy?{runGroupId:ids.runId}:{runId:ids.runId},preview=await client.current.request(base+'/report-preview?'+new URLSearchParams(selector));guard(token);if(!await verifiedReportPreview(preview,{studyId:route.studyId,...selector}))throw Error('报告预览与本次研究、分析或正文摘要不匹配，已停止展示。');guard(token);value.preview=preview;if(preview.studyTitle)value.studyTitle=preview.studyTitle;value.run={id:ids.runId,status:'completed',reviewStatus:'confirmed'};value.capabilities=preview.capabilities;value.docxExportStatus=preview.docxExportStatus;value.sourceCurrent=true;}
  return value;
 }
 async function readDelivery(token,artifactId,jobId){
  const report=await client.current.request(base+'/reports/'+artifactId);guard(token);if(!await checkDetail(report,{studyId:route.studyId,artifactId}))throw Error('固定报告与当前研究、版本或正文摘要不匹配，已停止交付。');guard(token);
  const next={report,studyTitle:report.studyTitle,capabilities:report.capabilities,docxExportStatus:report.docxExportStatus,sourceCurrent:true};
  if(!report.capabilities.canExport)return next;
  const job=archivedReportJob(report,route.studyId,jobId)??await client.current.request(base+'/report-exports/'+jobId);guard(token);if(!validReportJob(job,{studyId:route.studyId,artifactId,jobId}))throw Error('所选文件任务不属于此固定报告，已停止交付。');next.job=job;return next;
 }
 function apply(next){current.current=next;setView(old=>sameValue(old,next)?old:next);setVerified(true);}
 function failed(e,{preserveMarker=true}={}){if(e.stale)return;if(sensitive(e)){restrict(e.message,e.status===401);if(e.status===401)window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));}else safeView(e.message);if(!preserveMarker)forget();setError(e.message);}
 async function load({quiet=false,deliveryToken=null}={}){
  if(!route||!actor.current||reader.current||writer.current||delivery.current&&delivery.current!==deliveryToken)return false;const token=++epoch.current,r=Symbol();reader.current=r;if(!quiet)setBusy(true);
  try{await freshAuth(token);const next=await readView(token);guard(token);apply(next);if(catalog.current.visible)void refreshRecent(true);else clearRecent();if(!marker.current)setError('');if(!restored.current){restored.current=true;const saved=savedMarkers()[0];if(saved){restoreMarker(saved);setError('上次操作结果尚未确认，请先核对。');}}return true;}catch(e){if(token===epoch.current&&!e.stale)failed(e);return false;}finally{if(reader.current===r){reader.current=null;if(!quiet)setBusy(false);}}
 }
 useEffect(()=>{if(!route)return;const identity=e=>{const u=e.detail??getPlatformUser(),id=u.authenticated&&u.id?u.id:null;if(id===actor.current&&(u.authVersion===undefined||authVersion.current===null||u.authVersion===authVersion.current))return;restrict('',true);actor.current=id;if(id)void load();else setError('请登录后继续。');};identity({detail:getPlatformUser()});window.addEventListener('qiyan:user-change',identity);const check=()=>{if(document.visibilityState==='visible')void load({quiet:true});};window.addEventListener('focus',check);document.addEventListener('visibilitychange',check);const timer=setInterval(check,10000);return()=>{epoch.current++;catalog.current.request=null;delivery.current=null;client.current.invalidate();revokeDownload();clearInterval(timer);window.removeEventListener('qiyan:user-change',identity);window.removeEventListener('focus',check);document.removeEventListener('visibilitychange',check);};},[route?.studyId]);
 useEffect(()=>{if(!pending)return;const timer=setInterval(()=>{if(memory.current&&Date.now()-memory.current.at>=900000){memory.current=null;setRevision(x=>x+1);}},1000);return()=>clearInterval(timer);},[pending]);
 async function acknowledged(p,token,knownReceipt){
  await freshAuth(token);const receipt=knownReceipt??await client.current.request(reportReceiptPath(p));guard(token);if(!checkResult(receipt,p))throw Object.assign(Error('原操作结果尚不可确认，请保留核对记录。'),{unknown:true});clearRecent();selection.current={artifactId:receipt.artifactId,expectedRunId:p.action==='create'?p.targetId:null,runId:null,jobId:p.action==='export'?receipt.jobId:null};const next=p.action==='export'?await readDelivery(token,receipt.artifactId,receipt.jobId):await readView(token);guard(token);if(!next.report||!next.sourceCurrent||p.action==='export'&&!next.job){safeView('操作已保存，但当前报告或文件尚不可核对。');throw Error('操作已保存，但当前报告或文件尚不可核对，请核对上次结果。');}apply(next);forget();setRevision(x=>x+1);history.replaceState(null,'',reportsUrl(route.studyId,{artifactId:receipt.artifactId,...(next.job?{jobId:next.job.jobId}:{})}));setNotice(p.action==='create'?'固定报告已保存并进入待审核，请核对正文与来源。':p.action==='review'?'审核记录已保存，当前报告已核对。':p.action==='release'?'本研究固定报告已发布，尚未公开共享或沉淀为资产。':next.job.status==='ready'?'Word已就绪，正在核对交付条件。':next.job.status==='failed'?'Word准备失败，未交付文件；请核对状态与来源。':'Word任务已保存，文件尚未就绪。');return receipt;
 }
 async function send(action,body={},deliveryToken=null){
  if(!verified||marker.current||writer.current||!actor.current||delivery.current&&delivery.current!==deliveryToken||!canReportAction(action,current.current))return false;const savedMarker=savedMarkers()[0];if(savedMarker){restoreMarker(savedMarker);setError('有上次报告操作待核对，请先核对原结果。');return false;}if(reader.current){client.current.invalidate();reader.current=null;}const p={...scope(),action,targetId:action==='create'?current.current.run.id:current.current.report.artifactId,requestKey:crypto.randomUUID()};if(!validReportMarker(p,scope()))return false;
  try{sessionStorage.setItem(key(actor.current),JSON.stringify(p));}catch{setError('无法保留操作核对记录，请检查浏览器存储。');return false;}marker.current=p;memory.current={at:Date.now()};setPending(p);const token=++epoch.current,w=Symbol();writer.current=w;setBusy(true);setError('');setNotice('');let saved=false;
  try{await freshAuth(token);const value=await client.current.request(reportCommandPath(p),{method:'POST',body:{requestKey:p.requestKey,...body,...(action==='create'?{...(fullStudy?{runGroupId:p.targetId}:{runId:p.targetId}),previewHash:current.current.preview.previewHash}:{versionNo:1}),...(action==='export'?{format:'docx'}:{})}});guard(token);if(!checkResult(value,p))throw Object.assign(Error('未能确认操作结果，请核对。'),{unknown:true});saved=true;return await acknowledged(p,token,action==='export'?value:undefined);}catch(e){if(token===epoch.current&&!e.stale){if(!saved&&!e.unknown)forget();failed(e);setError(saved?'操作已保存，但当前状态尚未核对，请核对上次结果。':e.unknown?'上次操作结果尚未确认，请先核对，不能重复提交。':e.message);}return false;}finally{if(writer.current===w){writer.current=null;setBusy(false);}}
 }
 async function recover(deliveryToken=null){if(!marker.current||!verified&&marker.current.action!=='export'||reader.current||writer.current||delivery.current&&delivery.current!==deliveryToken)return false;const p=marker.current,token=++epoch.current,w=Symbol();writer.current=w;setBusy(true);setError('');try{return await acknowledged(p,token);}catch(e){if(token===epoch.current&&!e.stale){failed(e);setError(e.status===404?'尚未查到原操作结果，标记仍保留；请稍后继续核对，不要重复提交。':e.message);}return false;}finally{if(writer.current===w){writer.current=null;setBusy(false);}}}
 async function download(deliveryToken=null){
  if(!verified||marker.current||writer.current||delivery.current&&delivery.current!==deliveryToken||!current.current?.job||current.current.job.status!=='ready')return false;if(reader.current){client.current.invalidate();reader.current=null;}const token=++epoch.current,w=Symbol(),jobId=current.current.job.jobId,artifactId=current.current.report.artifactId;writer.current=w;setBusy(true);setError('');setNotice('');
  try{await freshAuth(token);const initial=await readDelivery(token,artifactId,jobId);guard(token);if(!canReportAction('export',initial)||initial.report.artifactId!==artifactId||initial.job?.jobId!==jobId||initial.job.status!=='ready')throw Error('报告或文件当前不可交付，请重新核对。');apply(initial);const controller=new AbortController();downloadController.current=controller;const response=await fetch('/api'+base+'/report-exports/'+jobId+'/file',{credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20000)]),headers:{Accept:DOCX_MIME}});guard(token);if(!response.ok){const problem=await response.json().catch(()=>null);throw Object.assign(Error(problem?.message||'当前报告文件暂不可下载。'),{status:response.status,code:problem?.code});}const bytes=await response.arrayBuffer();guard(token);if(!await verifyReportFile(bytes,initial.job.file,{mimeType:response.headers.get('Content-Type'),sha256:response.headers.get('X-File-SHA256'),contentLength:response.headers.get('Content-Length')}))throw Error('报告文件校验失败，已停止下载。');guard(token);await freshAuth(token);const latest=await readDelivery(token,artifactId,jobId);guard(token);if(!canReportAction('export',latest)||latest.report.artifactId!==artifactId||latest.report.contentHash!==initial.report.contentHash||latest.job?.jobId!==jobId||latest.job.status!=='ready'||!sameValue(latest.job.file,initial.job.file))throw Error('交付前报告或文件已有变化，已停止下载。');apply(latest);const url=URL.createObjectURL(new Blob([bytes],{type:DOCX_MIME}));downloadUrl.current=url;const link=document.createElement('a');link.href=url;link.download=latest.job.file.filename;link.hidden=true;document.body.append(link);link.click();link.remove();setTimeout(()=>{URL.revokeObjectURL(url);if(downloadUrl.current===url)downloadUrl.current=null;},1000);setNotice('DOCX已交给浏览器保存，请在下载列表查看。');return true;}catch(e){if(token===epoch.current&&!e.stale)failed(e);return false;}finally{downloadController.current=null;if(writer.current===w){writer.current=null;setBusy(false);}}
 }
 async function downloadWord(){
  if(delivery.current||marker.current||!verified||writer.current||!actor.current||!canDownloadReportWord(current.current))return false;
  const saved=savedMarkers()[0];if(saved){restoreMarker(saved);setError('有上次报告操作待核对，请先核对原结果。');return false;}
  if(reader.current){client.current.invalidate();reader.current=null;}
  const work={...scope(),artifactId:current.current.report.artifactId};delivery.current=work;setPreparingWord(true);setWordPhase('正在准备Word…');setError('');setNotice('');
  try{
   if(!current.current.job||current.current.job.status==='failed'){
    const prepared=await send('export',{},work);if(!currentDelivery(work))return false;
    if(!prepared){if(marker.current?.action!=='export'||marker.current.targetId!==work.artifactId)return false;setWordPhase('正在核对原准备结果…');if(!await recover(work)||!currentDelivery(work))return false;}
   }else if(current.current.job.status!=='ready'){setWordPhase('正在核对原文件任务…');if(!await load({quiet:true,deliveryToken:work})||!currentDelivery(work))return false;}
   if(!currentDelivery(work)||marker.current||current.current?.report?.artifactId!==work.artifactId||!canDownloadReportWord(current.current))return false;
   if(current.current.job?.status!=='ready'){setNotice(current.current.job?.status==='failed'?'Word准备失败，未下载；核对来源后可重新准备。':'Word仍在准备，尚未下载；稍后点击下载Word会继续核对同一任务。');return false;}
   setWordPhase('正在校验并下载Word…');return await download(work);
  }finally{if(delivery.current===work)stopDelivery();}
 }
 return {user:profile.current,view,recent,showRecent,busy:busy||preparingWord,verified,pending,error,notice,revision,actor:actor.current,preparingWord,wordPhase,blocked:busy||preparingWord||!verified||!!pending,load,send,recover,download,downloadWord};
}
