import {sameFileResult,fileVerified} from '../../src/capture-file-session.js';
import {resolveImportLabels} from '../../src/capture-import-session.js';
import {useEffect,useRef,useState} from 'react';
import {getPlatformUser} from '../../src/platform-user.js';
import {createCaptureClient,visitSetupBinding,sameSetupVisit,visitSetupCommand,validSetupReceipt,visitSetupProved,mayRetryVisitSetup,validCaptureMarker,captureCommandPath,captureReceiptPath,validCaptureResult,sameValue} from '../../src/formal-capture-session.js';
const clone=value=>structuredClone(value);
export default function useFormalCapture(route){
 const [view,setView]=useState(null),[busy,setBusy]=useState(false),[checking,setChecking]=useState(false),[verified,setVerified]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[pending,setPending]=useState(null),[revision,setRevision]=useState(0),[lastImport,setLastImport]=useState(null),[lastFile,setLastFile]=useState(null);
 const [setupRetry,setSetupRetry]=useState(null),resumeSetup=useRef(false),waitingForConnection=useRef(false);
 const confirmationHolds=useRef(new Map()),holdConfirmation=useRef(null);
 if(!holdConfirmation.current)holdConfirmation.current=operation=>{const hold=Symbol('capture-confirmation');confirmationHolds.current.set(hold,operation);return()=>confirmationHolds.current.delete(hold);};
 const actor=useRef(null),authVersion=useRef(null),epoch=useRef(0),writer=useRef(null),reader=useRef(null),client=useRef(null),memory=useRef(null),marker=useRef(null),restored=useRef(false),current=useRef(null),reset=useRef(0);
 const submissionChannel=useRef(null),retryKey=useRef(null),attempted=useRef(null);
 const completionInProgress='另一页正在完成访视，核对后将更新状态。';
 const isCompletion=p=>p?.domain==='visit'&&p.action==='complete';
 const canReconcile=p=>isCompletion(p)||p?.domain==='assignment'&&p.action==='submit';
 const base=route?'/research-studies/'+route.studyId:'',key=id=>'rh-capture-pending:'+id+':'+route.studyId;
 const scope=()=>({actor:actor.current,authVersion:authVersion.current,studyId:route?.studyId});
 function forget(){retryKey.current=null;if(actor.current&&route)try{sessionStorage.removeItem(key(actor.current));}catch{}memory.current=null;marker.current=null;setPending(null);setSetupRetry(null);resumeSetup.current=false;waitingForConnection.current=false;}
 function clear(message=''){epoch.current++;client.current?.invalidate();forget();actor.current=null;authVersion.current=null;writer.current=null;reader.current=null;current.current=null;restored.current=false;setView(null);setVerified(false);setBusy(false);setChecking(false);setError(message);setNotice('');setLastImport(null);setLastFile(null);reset.current++;setRevision(reset.current);}
 if(!client.current)client.current=createCaptureClient({onAccessLost:e=>{clear(e.message);if(e.status===401)window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));}});
 async function readView({fileSnapshot=false}={}){
  const value={};
  if(route.page==='s05'&&route.queryId){
   value.query=await client.current.request(base+'/data-queries/'+route.queryId);
   if(value.query.studyId!==route.studyId||value.query.query?.id!==route.queryId||!value.query.query.target?.ref?.assignmentId)throw Object.assign(Error('疑问与研究不匹配，请重新进入。'),{clear:true});
  }else if(route.page==='s09'&&!route.visitId&&!route.assignmentId){value.visits=await client.current.request(base+'/visits?limit=20');return value;}
  if(value.query&&route.assignmentId&&value.query.query.target.ref.assignmentId!==route.assignmentId)throw Object.assign(Error('疑问与表单不匹配。'),{clear:true});
  const assignmentId=route.assignmentId??(route.page==='s05'?value.query?.query.target.ref.assignmentId:null);
  const readCapture=async()=>{
   if(!assignmentId)return;
   value.capture=await client.current.request(base+'/assignments/'+assignmentId);
   if(!value.capture.assignment.subjectVisitId)throw Object.assign(Error('此表单未关联访视，请从受试者选择访视后继续。'),{clear:true});
   if(value.capture.studyId!==route.studyId||value.capture.assignment.id!==assignmentId||route.visitId&&value.capture.assignment.subjectVisitId!==route.visitId)throw Object.assign(Error('表单与访视不匹配，请从受试者重新进入。'),{clear:true});
  };
  const readVisit=async visitId=>{
   const data=await client.current.request(base+'/visits/'+visitId);
   if(data.studyId!==route.studyId||data.visit?.id!==visitId)throw Object.assign(Error('访视与研究不匹配，请重新进入。'),{clear:true});
   value.visit=data.visit;
   if(route.page!=='s09')return;
   try{
    const files=await client.current.request(base+'/visits/'+visitId+'/files?limit='+(fileSnapshot?'20':'1'));
    if(files.studyId!==route.studyId||files.visitId!==visitId||typeof files.capabilities?.canUploadPreprocessed!=='boolean'||!['available','unavailable'].includes(files.preprocessedUploadStatus))throw Error('文件当前权限暂不可核对，请重新读取。');
    value.fileAccess={capabilities:files.capabilities,preprocessedUploadStatus:files.preprocessedUploadStatus};if(fileSnapshot)value.files=files;
   }catch(e){if(e.stale||[401,403,404].includes(e.status))throw e;value.fileAccessError=e.message;}
  };
  const readQueries=async()=>{
   if(route.page==='s05'||assignmentId){
    value.queries=await client.current.request(base+'/data-queries?'+new URLSearchParams({limit:'20',...(assignmentId?{assignmentId}:{})}));
    if(route.page==='s05'&&(value.queries.studyId!==route.studyId||!Array.isArray(value.queries.items)||assignmentId&&value.queries.items.some(q=>q.target?.ref?.assignmentId!==assignmentId)))
     throw Object.assign(Error('疑问列表与当前研究或表单不匹配，请重新进入。'),{clear:true});
   }
   if(route.page==='s09'&&route.queryId){value.query=await client.current.request(base+'/data-queries/'+route.queryId);if(value.query.query.target.ref.assignmentId!==assignmentId)throw Object.assign(Error('疑问与表单不匹配。'),{clear:true});}
  };
  // A visit link already supplies both identifiers. Read independent branches
  // together and publish nothing until the study, visit and subject all match.
  if(route.visitId)await Promise.all([readVisit(route.visitId),readCapture(),readQueries()]);
  else{
   await Promise.all([readCapture(),readQueries()]);
   if(value.capture)await readVisit(value.capture.assignment.subjectVisitId);
  }
  const source=value.query?.query.source;
  if(route.page==='s05'&&source&&(source.visitId!==value.visit?.id||source.subjectId!==value.visit?.subject.id||source.assignmentId!==assignmentId))
   throw Object.assign(Error('疑问来源与访视不匹配，请重新进入。'),{clear:true});
  if(value.capture&&value.capture.assignment.subjectId!==value.visit?.subject.id)throw Object.assign(Error('表单与访视不匹配，请从受试者重新进入。'),{clear:true});
  return value;
 }
 // The receipt proves attribution. A committed revision alone only proves
 // that another submission is no longer safe, never who submitted it.
 function notifyCaptureChange(){
  try{submissionChannel.current?.postMessage('refresh');}catch{} // notification failure cannot undo a saved operation
 }
 async function checkCaptureOutcome(p,next){
  let received=false,receipt;
  try{
   receipt=await client.current.request(captureReceiptPath(p));
   if(!validCaptureResult(receipt,p))throw Error('操作回执与原请求不符，请核对当前记录。');
   received=true;
  }catch(e){
   if(e.status!==404||e.code!==(isCompletion(p)?'VISIT_RECEIPT_NOT_FOUND':'FORM_RECEIPT_NOT_FOUND'))throw e;
  }
  if(marker.current!==p||!validCaptureMarker(p,scope()))return null;
  if(isCompletion(p)){
   const here=next.visit?.id===p.visitId;
   const data=here?{visit:next.visit,studyId:route.studyId}:await client.current.request(base+'/visits/'+p.visitId);
   const v=data.visit,original=receipt?.visit,expected=memory.current?.body.expectedVersion;
   if(data.studyId!==p.studyId||v?.id!==p.visitId||!v.subject?.id||!Number.isSafeInteger(v.version)||
      received&&(original?.id!==p.visitId||original.status!=='completed'||original.subject?.id!==v.subject.id||
       !Number.isSafeInteger(original.version)||original.version>v.version)){
    throw Error('完成记录与原访视不一致，请核对原访视。');
   }
   if(v.status==='completed'&&v.actualCompletedAt&&['current','requires_review'].includes(v.completionIntegrity)&&
      (expected===undefined||v.version>expected)){
    return {submitted:true,received,receipt,notice:(here?'本次访视':'上次待核对的访视')+'已完成。'+
     (v.completionIntegrity==='requires_review'?'完成依据已变化，请重新核对依据。':received?'已核对原操作回执。':'已核对当前记录，无需重复完成。')};
   }
   const retry=here&&!received&&v.capabilities?.canComplete===true&&['in_progress','deviation'].includes(v.status)&&
    expected===v.version&&Date.now()-memory.current.createdAt<900000;
   return {received,retry};
  }
  const record=next.capture?.assignment.id===p.assignmentId?next.capture:
   await client.current.request(base+'/assignments/'+p.assignmentId);
  const {assignment:a,response:r,capabilities}=record;
  if(record.studyId!==p.studyId||a?.id!==p.assignmentId||!p.visitId||a.subjectVisitId!==p.visitId||
     !a.subjectId||next.visit?.id===p.visitId&&a.subjectId!==next.visit.subject.id)
   throw Error('无法核实原访视的表单，请从受试者详情重新核对。');
  const ref=r?.ref,body=memory.current?.body;
  if(r?.status==='submitted'&&!r.legacyUnversioned&&ref?.assignmentId===p.assignmentId&&
     ref.responseId&&(!r.id||r.id===ref.responseId)&&Number.isSafeInteger(ref.revisionNo)&&ref.revisionNo>0&&/^[a-f0-9]{64}$/.test(ref.contentHash)){
   return {submitted:true,received,receipt};
  }
  if(next.capture===record&&!received&&r?.status==='draft'&&!ref&&!r.locked&&capabilities?.canSubmit===true&&body&&
     r.version===body.expectedVersion&&Date.now()-memory.current.createdAt<900000)
   return {retry:true};
  return {received};
 }
 async function load({quiet=false,resetDraft=false,checkPending=false,peer=false}={}){
  if(!route||writer.current||reader.current||quiet&&confirmationHolds.current.size&&!canReconcile(marker.current)&&!(peer&&[...confirmationHolds.current.values()].every(canReconcile)))return false;if(!actor.current){if(!quiet)window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));return false;}const token=++epoch.current,id=actor.current,r={before:current.current};r.done=new Promise(resolve=>{r.resolve=resolve;});reader.current=r;setChecking(true);if(!quiet)setBusy(true);
  try{
   const initialAssignment=route.page==='s09'&&route.assignmentId&&!current.current;
   const read=async()=>{
    const me=await client.current.request('/auth/me');
    if(token!==epoch.current)return;
    if(me.accountId!==id||!Number.isSafeInteger(me.authVersion)||authVersion.current!==null&&authVersion.current!==me.authVersion){
     clear('登录状态已变化，请重新核对。');window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));return;
    }
    authVersion.current=me.authVersion;
    return readView({fileSnapshot:resetDraft||!current.current?.visit});
   };
   let next;
   try{next=await read();}catch(e){
    if(!initialAssignment||e.clear||e.stale||e.status&&e.status<500||token!==epoch.current)throw e;
    setNotice('读取表单中断，正在重新核对，无需再次分配。');
    next=await read();
   }
   if(token!==epoch.current)return false;
   if(initialAssignment)setNotice('');
   current.current=next;setView(next);setVerified(true);if(!marker.current)setError('');
   if(marker.current?.setup&&waitingForConnection.current&&quiet)resumeSetup.current=true;
   if(next.visit?.status==='completed'&&!marker.current)setNotice(message=>message===completionInProgress?'访视已完成，无需重复操作。':message);
   const restoring=!restored.current;
   if(!restored.current){restored.current=true;let p;try{p=JSON.parse(sessionStorage.getItem(key(id))||'null');}catch{}if(validCaptureMarker(p,scope())){marker.current=p;resumeSetup.current=!!p.setup;setPending(p);setError('上次操作结果尚未确认，请先核对。');}else if(p)forget();}
   const submission=marker.current;
   if(canReconcile(submission)&&!resetDraft&&(quiet||restoring||checkPending)){
    retryKey.current=null;
    const result=await checkCaptureOutcome(submission,next);
    if(!result||token!==epoch.current||marker.current!==submission)return false;
    if(result.submitted){
     forget();setError('');
     if(result.received)notifyCaptureChange();
     setNotice(result.notice??(next.capture?.assignment.id!==submission.assignmentId?'已核实上次待核对的表单已提交，无需重复操作。':result.received?'已核对原提交回执，表单已提交，无需重复操作。':'原请求未查到回执，但该表单已提交。请核对已保存内容，无需再次提交。'));
     if(checkPending)return result.receipt||false;
    }else{
     if(result.retry)retryKey.current=submission.requestKey;
     setNotice('');
     if(isCompletion(submission))setError(result.retry?'尚未查到完成记录，访视未变。可等待核对或按原请求重试。':'完成结果暂未核实，请保留原页，系统将继续核对。');
     else setError(result.received?'提交回执已收到，正在等待核对答卷，请勿重复提交。':result.retry?'暂未查到上次结果，原草稿未变。可等待自动核对或以原内容重试。':'暂未查到上次结果，当前无法安全重试，请保留页面并核对原表单。');
    }
   }
   if(resetDraft){reset.current++;setRevision(reset.current);}return true;
  }catch(e){if(token===epoch.current&&!e.stale){if(!current.current)setNotice('');setVerified(false);setError(e.message);if(e.clear||e.status===404){current.current=null;setView(null);}}return false;}
  finally{r.resolve(token===epoch.current&&!!current.current&&current.current!==r.before);if(reader.current===r){reader.current=null;setChecking(false);if(!quiet)setBusy(false);}}
 }
 useEffect(()=>{if(!route)return;const identity=e=>{const u=e.detail??getPlatformUser(),id=u.authenticated&&u.id?u.id:null;if(id===actor.current&&(u.authVersion===undefined||authVersion.current===null||u.authVersion===authVersion.current))return;clear();actor.current=id;if(id)void load();else setError('请登录后继续。');};window.addEventListener('qiyan:user-change',identity);identity({detail:getPlatformUser()});const check=()=>{if(document.visibilityState==='visible')void load({quiet:true,peer:true});};window.addEventListener('focus',check);document.addEventListener('visibilitychange',check);const timer=setInterval(()=>{if(document.visibilityState==='visible')void load({quiet:true});},10000);return()=>{epoch.current++;client.current.invalidate();clearInterval(timer);window.removeEventListener('qiyan:user-change',identity);window.removeEventListener('focus',check);document.removeEventListener('visibilitychange',check);};},[route?.studyId,route?.visitId,route?.assignmentId,route?.queryId]);
 useEffect(()=>{
  if(route?.page!=='s09')return;
  // A notification is only a wake-up signal. No identifiers or answers leave the tab.
  const changed=()=>{if(canReconcile(marker.current)||route.assignmentId||route.visitId)void load({quiet:true,peer:true});};
  const online=changed;
  window.addEventListener('online',online);
  let channel;
  try{
   channel=new window.BroadcastChannel('rh-visit-submit');
   channel.onmessage=changed;submissionChannel.current=channel;
  }catch{} // focus and the existing polling interval also reconcile
  return()=>{window.removeEventListener('online',online);channel?.close();submissionChannel.current=null;};
 },[route?.page,route?.studyId,route?.visitId,route?.assignmentId,route?.queryId]);
 useEffect(()=>{
  if(!canReconcile(pending)||busy||verified||attempted.current===pending)return;
  const timer=setTimeout(()=>{
   if(marker.current!==pending)return;
   attempted.current=pending;
   void load({quiet:true});
  },750);
  return()=>clearTimeout(timer);
 },[pending,busy,verified]);
 useEffect(()=>{if(!pending)return;const timer=setInterval(()=>{if(memory.current&&Date.now()-memory.current.createdAt>=900000){memory.current=null;setPending({...marker.current});reset.current++;setRevision(reset.current);}},1000);return()=>clearInterval(timer);},[pending]);
 async function waitForCheck(){
  const snapshot=view?.visit;
  if(reader.current&&!await reader.current.done)return false;
  const visit=current.current?.visit;
  // A background check may finish during the click. Never carry that click
  // across a different enrollment, protocol, person or visit revision.
  const matches=snapshot&&visit&&visit.id===snapshot.id&&visit.subject.id===snapshot.subject.id&&visit.protocolVersionId===snapshot.protocolVersionId&&visit.enrollmentId===snapshot.enrollmentId&&visit.visitPlan.id===snapshot.visitPlan.id&&visit.version===snapshot.version;
  if(!matches)setError('访视已有变化，本次尚未执行。请查看当前状态后继续。');
  return matches;
 }
 // Only the original explicit action, or an explicit retry after a fresh
 // receipt miss, may send a POST. Reload, reconnect and polling only read.
 async function runSetup(p,mode){
  if(marker.current!==p||writer.current||reader.current||!validCaptureMarker(p,scope())||route.page!=='s09'||!sameSetupVisit(p,current.current?.visit))return false;
  if(mode==='retry'&&setupRetry!==p.requestKey)return false;
  const token=++epoch.current,w=Symbol(),label=p.action==='start'?'访视启动':'表单分配';
  const active=()=>token===epoch.current&&writer.current===w&&marker.current===p&&validCaptureMarker(p,scope());
  const check=()=>{if(!active())throw Object.assign(Error('操作范围已变化。'),{stale:true});};
  const get=async path=>{check();const data=await client.current.request(path);check();return data;};
  const auth=async()=>{
   const me=await get('/auth/me');
   if(me.accountId!==p.actor||me.authVersion!==p.authVersion){clear('登录状态已变化，请重新核对。');window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));check();}
  };
  const write=async()=>{
   check();setNotice(p.action==='start'?'正在启动本次访视…':'正在分配现场表单…');
   try{
    const result=await client.current.request(captureCommandPath(p),{method:'POST',body:visitSetupCommand(p)});
    check();
    return validSetupReceipt(p,result)?result:null;
   }catch(e){
    check();
    if(e.unknown||e.status===408||e.status===499)return null;
    forget();setVerified(false);setNotice('');setError(e.message);
    throw e;
   }
  };
  writer.current=w;waitingForConnection.current=false;setBusy(true);setSetupRetry(null);setError('');
  let proof=null;
  try{
   if(mode==='send')proof=await write();
   let retry=mode==='retry';
   const delays=[0,500,1500];
   for(let index=0;index<delays.length;index++){
    const delay=delays[index];
    check();
    setNotice(proof?'正在核对'+label+'结果…':'正在核对上次'+label+'结果，请勿重复操作。');
    if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
    try{
     await auth();
     if(!proof){
      try{
       proof=await get(captureReceiptPath(p));
       if(!validSetupReceipt(p,proof))throw Object.assign(Error('原操作与当前访视不匹配，请核对。'),{clear:true});
      }catch(e){
       check();
       if(e.status!==404||e.code!==(p.action==='start'?'VISIT_RECEIPT_NOT_FOUND':'FORM_RECEIPT_NOT_FOUND'))throw e;
       if(!retry&&index<delays.length-1)continue;
       const fresh=await readView();check();
       if(!sameSetupVisit(p,fresh.visit)||fresh.visit.subject.id!==current.current.visit.subject.id)throw Object.assign(Error('访视或方案已变化，请重新进入。'),{clear:true});
       current.current=fresh;setView(fresh);setVerified(true);
       const allowed=mayRetryVisitSetup(p,fresh.visit);
       if(!retry||!allowed){
        if(allowed)setSetupRetry(p.requestKey);
        setNotice('');setError(allowed?'暂未查到原操作结果，仍可核对或按原请求重试。':'暂未查到原操作结果，访视条件已变化。请核对原记录，勿重复操作。');
        return false;
       }
       retry=false;await auth();proof=await write();
       if(!proof){index=-1;continue;}
      }
     }
     const [fresh,capture]=await Promise.all([
      readView(),p.action==='assign'?get(base+'/assignments/'+proof.result.id):null
     ]);
     check();
     if(fresh.visit.subject.id!==current.current.visit.subject.id||!visitSetupProved(p,proof,fresh.visit,capture))throw Object.assign(Error('原操作与当前访视或表单不匹配，请重新核对。'),{clear:true});
     current.current=fresh;setView(fresh);setVerified(true);forget();setError('');
     setNotice(p.action==='start'?'已核对，访视已开始。':'已核对，表单已分配。');
     return {...proof,checkedVisit:fresh.visit};
    }catch(e){
     check();
     const interrupted=!e.status||[408,499].includes(e.status)||e.status>=500;
     if(e.clear||e.stale||!interrupted||index===delays.length-1)throw e;
    }
   }
  }catch(e){
   if(active()&&!e.stale){
    setVerified(false);setNotice('');
    waitingForConnection.current=!e.clear&&(!e.status||[408,499].includes(e.status)||e.status>=500);
    if(e.clear){current.current=null;setView(null);}
    setError(e.clear?e.message:proof?'操作已受理，暂时无法核对当前状态，请继续核对。':'暂时无法核对'+label+'结果，原请求已保留。请恢复连接后核对。');
   }
  }finally{if(writer.current===w){writer.current=null;setBusy(false);}}
  return false;
 }
 useEffect(()=>{
  if(!pending?.setup||route.page!=='s09'||busy||checking||!sameSetupVisit(pending,view?.visit))return;
  const check=()=>{void runSetup(pending,'check');};
  if(resumeSetup.current){resumeSetup.current=false;check();}
  window.addEventListener('online',check);
  return()=>window.removeEventListener('online',check);
 },[pending,view?.visit?.id,busy,checking]);
 async function execute(p,body){
  if(writer.current||reader.current||!verified||!validCaptureMarker(p,scope()))return false;const token=++epoch.current,w=Symbol();writer.current=w;setBusy(true);setError('');setNotice('');let acknowledged=false;
  try{const result=await client.current.request(captureCommandPath(p),{method:'POST',body});if(token!==epoch.current)return false;if(!validCaptureResult(result,p)||p.domain==='file'&&result.sourceSha256!==memory.current?.fileSourceSha256)throw Object.assign(Error('未能确认操作结果，请核对。'),{unknown:true});acknowledged=true;if(canReconcile(p))notifyCaptureChange();memory.current=null;const checked=await readAcknowledged(p,result);if(token!==epoch.current)return false;writer.current=null;
   if(!await load({resetDraft:true})){setNotice('已保存，但当前状态暂时无法核对；请先重新核对。');return false;}finishAcknowledged(p,checked);return checked??result;
  }catch(e){if(token===epoch.current&&!e.stale){if(!e.unknown&&!acknowledged)forget();setVerified(false);setError(acknowledged?'操作已保存，但当前状态暂时无法核对；请先核对。':e.unknown?'上次操作结果尚未确认，输入仍保留；请先核对。':e.message);}return false;}
  finally{if(writer.current===w)writer.current=null;setBusy(false);}
 }
 // Serialize the final confirmation, not the reviewer’s entire editing session.
 // A peer's message is never authority to mark this visit complete.
 async function withCompletionLock(p,work){
  const locks=globalThis.navigator?.locks;
  if(!isCompletion(p)||!locks?.request)return work();
  const token=epoch.current;
  return locks.request('rh-complete:'+p.studyId+':'+p.visitId,{mode:'exclusive',ifAvailable:true},lock=>{
   if(token!==epoch.current||!validCaptureMarker(p,scope()))return false;
   if(!lock){setNotice(completionInProgress);return false;}
   return work();
  });
 }
 async function send(domain,action,body,targets={}){
  if(marker.current||!actor.current||busy||writer.current)return false;if(reader.current||!verified){setNotice('本次尚未执行，输入仍保留。'+(reader.current?'正在核对当前状态，请等待核对完成后确认。':'请先重新核对当前状态，再确认。'));return false;}
  const p={...scope(),visitId:targets.visitId??current.current?.visit?.id??null,assignmentId:targets.assignmentId===null?null:targets.assignmentId??current.current?.capture?.assignment.id??null,queryId:targets.queryId??null,domain,action,requestKey:crypto.randomUUID()};
  if(domain==='visit'&&['start','assign'].includes(action)){
   const visit=current.current?.visit;
   if(!visit||visit.id!==p.visitId)return false;
   p.assignmentId=null;
   p.setup=visitSetupBinding(visit,action,body);
  }
  if(!validCaptureMarker(p,scope())){setError('当前对象无法核对，请重新进入。');return false;}
  return withCompletionLock(p,async()=>{
   if(isCompletion(p)){
    if(!await load()||marker.current||!validCaptureMarker(p,scope()))return false;
    const v=current.current?.visit;
    if(!v||v.id!==p.visitId||v.version!==body.expectedVersion||!v.capabilities?.canComplete||!['in_progress','deviation'].includes(v.status)){
     setNotice(v?.id===p.visitId&&v.status==='completed'?'访视已完成，无需重复操作。':'访视状态或权限已变化，请重新核对。');
     return false;
    }
   }
   try{sessionStorage.setItem(key(actor.current),JSON.stringify(p));}catch{setError('无法保留操作核对记录，请检查浏览器存储。');return false;}
  marker.current=p;setPending(p);if(p.setup)return runSetup(p,'send');if(domain==='import')setLastImport(null);if(domain==='file')setLastFile(null);memory.current={createdAt:Date.now(),body:clone({...body,requestKey:p.requestKey}),...(domain==='file'?{fileSourceSha256:targets.sourceSha256}:{})};return execute(p,memory.current.body);
  });
 }
 async function readAcknowledged(p,result){
  if(p.domain==='file'){const current=await client.current.request(captureReceiptPath(p));if(!validCaptureResult(current,p)||!sameFileResult(current,result))throw Error('上次文件结果暂不可核对。');return current;}
  if(p.domain==='import'){const current=await client.current.request(base+'/imports/receipts/'+p.requestKey);if(!validCaptureResult(current,p)||!sameValue(current.rows,result.rows)||current.source.csvSha256!==result.source.csvSha256||current.formVersionId!==result.formVersionId)throw Error('上次导入结果暂不可核对。');return resolveImportLabels(current,(...args)=>client.current.request(...args));}
  else if(p.domain==='email'){const current=await client.current.request(base+'/email-invitations/'+result.invitationId);if(current.studyId!==p.studyId||current.visitId!==p.visitId||current.assignmentId!==result.assignmentId)throw Error('上次邀请与当前访视不匹配。');}
  else if(p.domain==='query'){const current=await client.current.request(base+'/data-queries/'+result.result.id);if(current.query.target.ref.assignmentId!==p.assignmentId)throw Error('上次结果与当前表单不匹配。');}
  else if(p.domain==='assignment'||p.action==='assign'){const current=await client.current.request(base+'/assignments/'+(p.action==='assign'?result.result.id:p.assignmentId));if(p.visitId&&current.assignment.subjectVisitId!==p.visitId)throw Error('上次结果与当前访视不匹配。');}
  else await client.current.request(base+'/visits/'+p.visitId);
 }
 async function recover(retry=false){
  const p=marker.current;
  if(!p||writer.current||reader.current||!validCaptureMarker(p,scope()))return false;
  if(p.setup)return runSetup(p,retry?'retry':'check');
  if(canReconcile(p)){
   const run=async()=>{
   const allowed=retry&&retryKey.current===p.requestKey;
   const outcome=await load({checkPending:true});
   if(!outcome||!validCaptureMarker(p,scope()))return false;
   if(marker.current!==p)return validCaptureResult(outcome,p)?outcome:false;
   if(!allowed||retryKey.current!==p.requestKey||!memory.current)return false;
   retryKey.current=null;attempted.current=null;
   return execute(p,memory.current.body);
   };
   return retry?withCompletionLock(p,run):run();
  }
  if(!verified){
   if(retry||p.domain!=='visit'||p.action!=='assign'||!await load())return false;
   if(marker.current!==p||writer.current||reader.current||!validCaptureMarker(p,scope()))return false;
  }
  if(retry&&!['email','import','file'].includes(p.domain)&&memory.current&&Date.now()-memory.current.createdAt<900000)return execute(p,memory.current.body);
  const token=++epoch.current,w=Symbol();writer.current=w;setBusy(true);setError('');
  try{const result=await client.current.request(captureReceiptPath(p));if(token!==epoch.current)return false;if(!validCaptureResult(result,p))throw Error('上次操作暂时无法确认，请稍后核对。');const checked=await readAcknowledged(p,result);if(token!==epoch.current)return false;writer.current=null;if(!await load({resetDraft:true})){setError('已查到结果，但当前状态暂时无法核对。');return false;}finishAcknowledged(p,checked);return checked??result;
  }catch(e){if(token===epoch.current&&!e.stale){if(p.domain==='file'&&e.status===404)setLastFile(null);setError(e.status===404?'暂未查到上次结果，请保留当前状态，稍后继续核对。':e.message);}return false;}
  finally{if(writer.current===w)writer.current=null;setBusy(false);}
 }
 function finishAcknowledged(p,checked){
  setError('');if(p.domain==='import')setLastImport(checked);if(p.domain==='file')setLastFile(checked);
  if(p.domain==='file'&&!fileVerified(checked)){setNotice('文件与特征已登记，存储内容核验尚未完成。请核对以下状态。');return;}
  forget();setNotice('已保存并核对当前状态。');
 }
 async function verifyFile(){
  const p=marker.current;if(!p||p.domain!=='file'||!lastFile||fileVerified(lastFile)||writer.current||reader.current||!verified||!validCaptureMarker(p,scope())||!validCaptureResult(lastFile,p))return false;
  const token=++epoch.current,w=Symbol();writer.current=w;setBusy(true);setError('');
  try{const result=await client.current.request(captureReceiptPath(p)+'/verify',{method:'POST',body:{}});if(token!==epoch.current)return false;if(!validCaptureResult(result,p)||!sameFileResult(result,lastFile))throw Error('文件核验结果暂不可确认，请核对原回执。');const checked=await readAcknowledged(p,result);if(token!==epoch.current)return false;writer.current=null;if(!await load({resetDraft:true})){setError('文件核验已返回，但当前状态暂时无法核对。');return false;}finishAcknowledged(p,checked);return checked;
  }catch(e){if(token===epoch.current&&!e.stale){if(e.status===404)setLastFile(null);setError(e.unknown?'核验结果尚未确认，请核对原回执。':e.message);}return false;}
  finally{if(writer.current===w)writer.current=null;setBusy(false);}
 }
 async function more(kind,reportPageError){const page=current.current?.[kind];if(busy||!verified||!page?.nextCursor)return;const token=++epoch.current;setBusy(true);try{const suffix=kind==='visits'?'/visits':'/data-queries',params=new URLSearchParams({limit:'20',cursor:page.nextCursor,...(kind==='queries'&&route.assignmentId?{assignmentId:route.assignmentId}:kind==='queries'&&current.current.capture?{assignmentId:current.current.capture.assignment.id}:{})}),next=await client.current.request(base+suffix+'?'+params);if(token!==epoch.current)return;if(next.nextCursor===page.nextCursor||next.items.some(v=>page.items.some(x=>x.id===v.id)))throw Error('列表无法继续，请重新核对。');const merged={...current.current,[kind]:{...next,items:[...page.items,...next.items]}};current.current=merged;setView(merged);reportPageError?.('');}catch(e){if(token===epoch.current)(reportPageError??setError)(e.message);}finally{if(token===epoch.current)setBusy(false);}}
 return {lastImport,lastFile,verifyFile,waitForCheck,canVerifyFile:marker.current?.domain==='file'&&!!lastFile&&!fileVerified(lastFile)&&verified&&!busy,view,busy,checking,holdConfirmation:holdConfirmation.current,verified,error,notice,pending,revision,load,send,recover,more,setError,setNotice,request:(...args)=>client.current.request(...args),completionChecked:isCompletion(pending)&&retryKey.current===pending.requestKey,canRetry:canReconcile(pending)?verified&&!!memory.current&&retryKey.current===pending.requestKey:pending?.setup?setupRetry===pending.requestKey:!['email','import','file'].includes(marker.current?.domain)&&!!memory.current&&Date.now()-memory.current.createdAt<900000,blocked:busy||!verified||!!pending,actor:actor.current,authVersion:authVersion.current};
}
