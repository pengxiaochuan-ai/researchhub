import {surveyReceipt,visitCompletionNotice} from '../../src/capture-visit-list.js';
import CaptureFiles,{canUploadOriginal} from './CaptureFiles.jsx';
import {studyDataAiHref} from '../../src/study-data-navigation.js';
import VisitReviewPanel from './VisitReviewPanel.jsx';
import useVisitWorkflow from './useVisitWorkflow.js';
import {visitOriginalStatus,nextVisitCapture,pendingOnsiteForms,visitReviewAwaitingIndependent} from '../../src/visit-workflow-session.js';
import {getPlatformUser} from '../../src/platform-user.js';
import './visit-workflow.css';
import {formalTasksUrl} from '../../src/formal-tasks-session.js';
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {Button} from './Components.jsx';
import CaptureConfirmation from './CaptureConfirmation.jsx';
import CaptureAssignment from './CaptureAssignment.jsx';
import CaptureEmailInvitation from './CaptureEmailInvitation.jsx';
import {captureModes} from '../../src/questionnaire-h5-session.js';
import {captureUrl} from '../../src/formal-capture-session.js';
import {subjectUrl} from '../../src/research-subjects-session.js';
import {captureErrors} from '../../src/feature-capture-messages.js';

function FeatureCaptureNote({check}){
 if(!check)return null;
 if(check.issue)return <p role="alert">{check.issue==='personnel'?captureErrors.FEATURE_CAPTURE_PERSONNEL:captureErrors.FEATURE_CAPTURE_SETUP}</p>;
 if(!check.assigned)return <p>请由方案指定的归档人上传舌图、语音和 EEG 原件。</p>;
 const {tongue,audio,eeg}=check;
 return <details>
  <summary>采集前核对设备和文件要求</summary>
  <p>舌图 · {tongue.deviceId}（{tongue.protocolId}） · 8 位 RGB PNG，{tongue.width} × {tongue.height} 像素，校准 {tongue.calibration}。</p>
  <p>语音 · {audio.deviceId}（{audio.protocolId}） · 单声道 PCM WAV，{audio.rate} Hz，{audio.bits} 位，至少 {audio.minSamples} 个采样点，任务 {audio.task}。</p>
  <p>EEG · {eeg.deviceId}（{eeg.protocolId}） · 单段 EEGLAB（MAT v5，µV），{eeg.rate} Hz，每通道至少 {eeg.minSamples} 个采样点，导联 {eeg.lead}，参考 {eeg.reference}。</p>
 </details>;
}

export const visitStatus={planned:'计划中',due_soon:'即将到期',overdue:'已逾期',in_progress:'进行中',deviation:'有偏差',completed:'已完成',cancelled:'已取消'};
const fulfillmentStatus={missing:'未完成',satisfied:'已满足',waived:'已豁免',pending:'待核对',not_applicable:'不适用'};
export const date=value=>value?new Date(value).toLocaleDateString('sv-SE'):'等待安排';
export default function CaptureVisit({route,session,onDirty}){
 const visit=session.view.visit,[afterSubmit,setAfterSubmit]=useState(null),[confirm,setConfirm]=useState(null),[reason,setReason]=useState(''),reasonBase=useRef(null),[reviewOpen,setReviewOpen]=useState(()=>location.hash==='#visit-review'),[flowBusy,setFlowBusy]=useState(false),flowRunning=useRef(false),focusedAssignment=useRef(null),focusedCompletion=useRef(null),dirtyFields=useRef({}),[draftDirty,setDraftDirty]=useState(false);
 const [preparing,setPreparing]=useState(''),flowEpoch=useRef(0);
 useEffect(()=>()=>{flowEpoch.current++;},[route.studyId,visit?.id,session.actor,session.authVersion]);
 const focusedRequirement=useRef(null);
 useEffect(()=>{
  const hash=location.hash;
  const requirement=visit.visitPlan.requirements.find(r=>hash==='#capture-requirement-'+r.id);
  if(requirement&&!route.assignmentId&&!session.busy&&session.verified&&focusedRequirement.current!==hash){focusedRequirement.current=hash;focus('capture-requirement-'+requirement.id);}
 },[visit.id,route.assignmentId,session.busy,session.verified]);
 const markDirty=useCallback((key,value)=>{dirtyFields.current[key]=value;setDraftDirty(Object.entries(dirtyFields.current).some(([name,dirty])=>dirty&&!['visitReview','visitFlow','visitReason'].includes(name)));onDirty?.(key,value);},[onDirty]);
 const workflowRoute={...route,visitId:visit?.id},workflow=useVisitWorkflow({route:workflowRoute,session:{...session,blocked:session.blocked||draftDirty||flowBusy},onDirty:markDirty,onExpanded:setReviewOpen});
 useEffect(()=>{
  if(!afterSubmit)return;
  if(afterSubmit.actor!==session.actor||afterSubmit.authVersion!==session.authVersion||afterSubmit.studyId!==route.studyId||afterSubmit.visitId!==visit?.id||afterSubmit.assignmentId!==route.assignmentId){setAfterSubmit(null);return;}
  if(session.blocked||session.checking||workflow.blocked||flowBusy)return;
  setAfterSubmit(null);void continueCapture(false,false);
 },[afterSubmit,session.actor,session.authVersion,route.studyId,route.assignmentId,visit?.id,session.blocked,session.checking,workflow.blocked,flowBusy]);
 useEffect(()=>{
  const assignmentId=session.view.capture?.assignment.id;
  if(!assignmentId||assignmentId!==route.assignmentId||route.fixedRef||route.queryId||!session.verified||session.busy||session.checking||session.pending)return;
  const target=document.getElementById?.('fc-assignment-title'),key=JSON.stringify([session.actor,session.authVersion,route.studyId,visit?.id,assignmentId]);
  if(!target||focusedAssignment.current===key)return;
  let active=true;const frame=requestAnimationFrame(()=>{const user=getPlatformUser();if(!active||!target.isConnected||user.id!==session.actor||user.authVersion!==session.authVersion)return;target.scrollIntoView({block:'start'});target.focus({preventScroll:true});focusedAssignment.current=key;});
  return()=>{active=false;cancelAnimationFrame(frame);};
 },[session.actor,session.authVersion,route.studyId,route.assignmentId,route.fixedRef,route.queryId,visit?.id,session.view.capture?.assignment.id,session.verified,session.busy,session.checking,session.pending]);
 useEffect(()=>{
  const batch=workflow.batch;
  if(!reviewOpen||!workflow.summary||batch?.status!=='completed'||!batch.batchId||!visit?.capabilities.canComplete||!session.verified||session.busy||session.checking||session.pending||workflow.blocked||workflow.busy)return;
  const target=document.getElementById?.('visit-review-result'),key=JSON.stringify([session.actor,session.authVersion,route.studyId,visit.id,batch.batchId]);
  if(!target||focusedCompletion.current===key)return;
  let active=true;const frame=requestAnimationFrame(()=>{const user=getPlatformUser();if(!active||!target.isConnected||user.id!==session.actor||user.authVersion!==session.authVersion)return;target.scrollIntoView({block:'start'});target.focus({preventScroll:true});focusedCompletion.current=key;});
  return()=>{active=false;cancelAnimationFrame(frame);};
 },[reviewOpen,!!workflow.summary,workflow.batch?.batchId,workflow.batch?.status,workflow.blocked,workflow.busy,visit?.id,visit?.capabilities.canComplete,route.studyId,session.actor,session.authVersion,session.verified,session.busy,session.checking,session.pending]);
 useEffect(()=>{
  if(confirm?.action==='complete'&&!session.pending&&session.verified&&visit?.status==='completed')setConfirm(null);
 },[confirm,session.pending,session.verified,visit?.status]);
 function submitted(result){const receipt=result?.receipt;if(receipt?.action!=='form.submit'||receipt.targetId!==route.assignmentId||result.studyId!==route.studyId)return;setAfterSubmit({actor:session.actor,authVersion:session.authVersion,studyId:route.studyId,visitId:visit.id,assignmentId:route.assignmentId});}
 function openConfirm(action,expectedVersion){setConfirm({action,expectedVersion,operation:{actor:session.actor,authVersion:session.authVersion,studyId:route.studyId,visitId:visit.id,assignmentId:null,domain:'visit',action},trigger:document.activeElement});}
 if(!visit)return null;
 const operationBlocked=session.blocked||workflow.blocked||flowBusy,blocked=operationBlocked||draftDirty,childSession={...session,blocked:operationBlocked};
 function focus(id){requestAnimationFrame(()=>{const node=document.getElementById(id);node?.scrollIntoView({block:'start'});node?.focus({preventScroll:true});});}
 function openReview(){setReviewOpen(true);focus('visit-review');}
 async function continueCapture(start=false,explicit=true){
  if(flowRunning.current||session.blocked||workflow.blocked)return;
  const epoch=flowEpoch.current,release=session.holdConfirmation();
  const active=()=>{
   const user=getPlatformUser();
   return flowEpoch.current===epoch&&user.id===session.actor&&user.authVersion===session.authVersion;
  };
  async function readVisit(result){
   const value=result?.checkedVisit?{studyId:result.studyId,visit:result.checkedVisit}:await session.request('/research-studies/'+route.studyId+'/visits/'+visit.id),current=value.visit;
   if(!active())return null;
   if(value.studyId!==route.studyId||current?.id!==visit.id||current.subject?.id!==visit.subject.id||current.enrollmentId!==visit.enrollmentId||current.protocolVersionId!==visit.protocolVersionId||current.visitPlan?.id!==visit.visitPlan.id)throw Error('访视或方案已变化，请重新核对。');
   return current;
  }
  const target={visitId:visit.id,assignmentId:null};
  flowRunning.current=true;setFlowBusy(true);onDirty?.('visitFlow',true);
  let prepared=0;
  try{
   if(!active())return;
   setPreparing('正在核对本次访视…');
   if((session.waitForCheck&&!await session.waitForCheck())||!active())return;
   let started;
   if(start){
    if(!visit.capabilities.canStart)return;
    setPreparing('');
    started=await session.send('visit','start',{expectedVersion:visit.version},target);
    if(!started||!active())return;
   }
   let current=await readVisit(started);if(!current)return;
   // Explicit start/continue prepares the fixed on-site list. A proven submit
   // still advances one item only, without opening a new batch in the background.
   const batch=explicit&&visit.capabilities.canAssign&&current.visitPlan.requirements.filter(r=>r.kind==='form_response').length>1;
   if(batch){
    const pending=pendingOnsiteForms(current);
    for(const [index,row] of pending.entries()){
     if(!active())return;
     if(current.assignments.some(a=>a.formVersionId===row.formVersionId))continue;
     if(!pendingOnsiteForms(current).some(r=>r.requirementId===row.requirementId&&r.formVersionId===row.formVersionId))throw Error('访视要求或采集条件已变化，请重新核对。');
     setPreparing('现场必采表 '+(index+1)+' / '+pending.length);
     const result=await session.send('visit','assign',{formVersionId:row.formVersionId},target);
     if(!active())return;
     if(!result){
      if(prepared)session.setNotice('已分配 '+prepared+' 张现场表。请先核对本次操作，再继续采集。');
      return;
     }
     current=await readVisit(result);if(!current)return;
     if(!current.assignments.some(a=>a.id===result.result.id&&a.formVersionId===row.formVersionId&&a.mode==='researcher'))throw Error('尚未核对到现场表单，请先刷新访视。');
     prepared++;
    }
   }
   const next=nextVisitCapture(current);
   if(next.kind==='open'){session.setNotice('正在打开已分配的表单…');session.go(captureUrl('s09',route.studyId,{visitId:visit.id,assignmentId:next.assignmentId}));return;}
   if(next.kind==='assign'&&!batch&&(!start||visit.capabilities.canAssign)){
    setPreparing('');
    const result=await session.send('visit','assign',{formVersionId:next.formVersionId},target);
    if(result&&active()){
     session.setNotice('正在打开已分配的表单…');
     session.go(captureUrl('s09',route.studyId,{visitId:visit.id,assignmentId:result.result.id}));
    }
    return;
   }
   if(next.kind==='requirement'||next.kind==='assign'){focus('capture-requirement-'+next.requirementId);return;}
   openReview();
  }catch(error){if(active()&&!error.stale)session.setError((prepared?'已分配 '+prepared+' 张现场表。':'')+error.message);}
  finally{release();flowRunning.current=false;setPreparing('');setFlowBusy(false);onDirty?.('visitFlow',false);}
 }
 const next=nextVisitCapture(visit),inProgress=['in_progress','deviation'].includes(visit.status),completeInReview=reviewOpen&&!!workflow.summary&&visit.capabilities.canComplete;
 const waitingIndependent=next.kind==='review'&&visit.status!=='completed'&&(workflow.summary?workflow.summary.canStartBatch===false&&workflow.summary.items.some(visitReviewAwaitingIndependent):visitReviewAwaitingIndependent(session.view.capture));
 async function command(action,expectedVersion=visit.version){if(blocked)return false;if(action==='reverify'&&!reason.trim())return session.setError('请填写重新核对的原因。');return session.send('visit',action,{expectedVersion,...(action==='reverify'?{reason:reason.trim()}:{})},{visitId:visit.id,assignmentId:null});}
 function completed(){setReason('');reasonBase.current=null;onDirty?.('visitReason',false);setConfirm(null);}
 async function assign(requirement){if(blocked)return;const result=await session.send('visit','assign',{formVersionId:requirement.config.formVersionId},{visitId:visit.id});if(result)session.go(captureUrl('s09',route.studyId,{visitId:visit.id,assignmentId:result.result.id}));}
 const completionNotice=visitCompletionNotice(visit.completionIntegrity);
 const receipt=surveyReceipt(visit,workflow.summary,visitStatus[visit.status]);
 const waitingAnchor=visit.scheduleState==='pending_anchor';
 const startLabel=!receipt?(visit.capabilities.canAssign?'开始采集':'开始访视'):
  next.kind!=='review'?'开始访视并补齐采集':
  waitingIndependent?'开始访视并查看待审项':
  visit.assignments.some(a=>a.mode==='patient_h5'&&a.response?.status==='submitted')?'开始访视并核对答卷':'开始访视并核对记录';
 return <><section className="fc-visit-summary"><h2>{visit.subject.subjectId} · {visit.visitPlan.name}</h2><p>{receipt||visitStatus[visit.status]||'状态待核对'} · {waitingAnchor?'等待起始事件，暂不能采集。可查看已有记录。':date(visit.targetDate)}</p>{!waitingAnchor&&<p>访视窗口：{date(visit.windowStart)} 至 {date(visit.windowEnd)}</p>}{visit.actualCompletedAt&&<p>完成日期：{date(visit.actualCompletedAt)}{completionNotice&&' · '+completionNotice}</p>}<div className="ep-actions">{!waitingAnchor&&<a href={captureUrl('s09',route.studyId)+'#csv-import'}>批量录入</a>}<a href={formalTasksUrl({studyId:route.studyId})}>查看执行任务</a><a href={subjectUrl('s04',route.studyId,visit.subject.id)}>返回受试者详情</a><a href={captureUrl('s05',route.studyId,{visitId:visit.id,assignmentId:route.assignmentId})}>查看数据疑问</a>{waitingAnchor?null:visit.capabilities.canStart&&!(receipt&&visit.capabilities.canComplete)?<Button primary disabled={blocked||!!visit.featureCapture?.issue} onClick={()=>void continueCapture(true)}>{startLabel}</Button>:visit.completionIntegrity==='requires_review'?<Button primary disabled={blocked} onClick={openReview}>核对更正影响</Button>:visit.capabilities.canComplete?(completeInReview?null:<Button data-visit-complete="true" primary disabled={blocked} onClick={()=>openConfirm('complete',visit.version)}>完成访视</Button>):inProgress&&next.kind!=='review'?<Button primary disabled={blocked} onClick={()=>void continueCapture()}>继续采集</Button>:<Button primary disabled={blocked} onClick={openReview}>{visit.status==='completed'?'查看本次记录':waitingIndependent?'查看待审项':'集中审阅'}</Button>}</div>{preparing&&<p role="status">{preparing}</p>}{waitingIndependent&&<p role="status">已提交，待独立审阅。</p>}</section><section className="fc-requirements"><h3>本次采集要求</h3><FeatureCaptureNote check={visit.featureCapture}/><ul>{visit.visitPlan.requirements.map(r=>{const original=visit.originals?.[r.id],f=visit.fulfillments.find(x=>x.visitRequirementId===r.id),assignment=visit.assignments.find(a=>a.formVersionId===r.config?.formVersionId),modes=captureModes(r.config);return <li id={'capture-requirement-'+r.id} tabIndex={-1} key={r.id}><div><strong>{r.name}</strong> · {r.required?'必采':'选采'} · {visitOriginalStatus(visit,r)||fulfillmentStatus[f?.status]||'待核对'}</div>{r.kind==='form_response'?assignment?<a href={captureUrl('s09',route.studyId,{visitId:visit.id,assignmentId:assignment.id})}>{assignment.id===session.view.capture?.assignment.id?'当前表单':'打开表单'}</a>:!waitingAnchor&&visit.capabilities.canAssign&&r.config?.formVersionId&&modes.includes('researcher')?<Button disabled={blocked} onClick={()=>void assign(r)}>填写{r.name}</Button>:waitingAnchor?null:<p>{modes.includes('researcher')?'当前不能开始填写，请核对访视安排与参与条件。':modes.includes('patient_h5')?'本项由受试者自填。':'采集方式暂不可核对，请联系研究管理员。'}</p>:original==='missing'&&!blocked&&(!visit.featureCapture||visit.featureCapture.assigned)&&canUploadOriginal(route,childSession)?<a href={studyDataAiHref({studyId:route.studyId,subjectId:visit.subject.id,visitId:visit.id})}>到岐研 AI 上传并归档</a>:<p>{!original&&'此项请按研究安排完成，不能用表单提交代替。 '}<a href="#visit-files" onClick={()=>{const node=document.getElementById('visit-files');const details=node?.querySelector('details');if(details)details.open=true;focus('visit-files');}}>查看文件与处理记录</a></p>}{r.kind==='form_response'&&modes.includes('patient_h5')&&(!assignment||assignment.mode==='patient_h5')&&<CaptureEmailInvitation key={r.id} route={route} session={childSession} requirement={r} assignment={assignment} onDirty={markDirty}/>}</li>;})}</ul></section>{session.view.capture&&<CaptureAssignment key={session.view.capture.assignment.id+':'+session.revision} route={route} session={childSession} onDirty={markDirty} onSubmitted={submitted}/>}<div id="visit-files" tabIndex={-1}><CaptureFiles route={route} session={childSession} onDirty={markDirty}/></div><section className="fc-visit-complete"><h3>访视完成</h3><VisitReviewPanel route={workflowRoute} session={{...session,blocked:session.blocked||draftDirty||flowBusy}} workflow={workflow} expanded={reviewOpen} onExpand={setReviewOpen} onComplete={completeInReview?()=>openConfirm('complete',visit.version):undefined}/>{draftDirty&&<p>请先暂存或取消当前未保存输入，再集中审阅。</p>}{visit.status==='completed'?<p>{visit.completionIntegrity==='current'?'已完成，本次依据已核对。':visit.completionIntegrity==='requires_review'?'完成历史保留；当前依据已变化，需审阅、锁定后重新核对。':'完成历史保留；旧依据版本无法核验。'}</p>:<p>全部必采项满足后，由有权人员核对并完成本次访视。</p>}{visit.capabilities.canReverify&&<><label className="ep-label">重新核对原因<textarea maxLength={5000} value={reason} onChange={e=>{if(reasonBase.current===null)reasonBase.current=visit.version;setReason(e.target.value);onDirty('visitReason',Boolean(e.target.value));}}/></label>{reasonBase.current!==null&&reasonBase.current!==visit.version&&<p role="alert">访视已有变化，原因已保留。<Button disabled={blocked} onClick={()=>{reasonBase.current=null;setReason('');onDirty('visitReason',false);}}>核对后重新填写原因</Button></p>}<Button primary disabled={blocked||!reason.trim()||reasonBase.current!==null&&reasonBase.current!==visit.version} onClick={()=>openConfirm('reverify',reasonBase.current??visit.version)}>重新核对完成依据</Button></>}{confirm&&<CaptureConfirmation session={session} currentStudyId={route.studyId} operation={confirm.operation} disabled={blocked||visit.version!==confirm.expectedVersion||(confirm.action==='complete'?!visit.capabilities.canComplete:!visit.capabilities.canReverify)} title={confirm.action==='complete'?'确认完成本次访视？':'确认重新核对完成依据？'} confirmLabel="确认" danger={false} returnFocus={confirm.trigger} onCancel={()=>setConfirm(null)} onConfirm={()=>command(confirm.action,confirm.expectedVersion)} onCompleted={completed}><p>{visit.subject.subjectId} · {visit.visitPlan.name}</p><p>{confirm.action==='complete'?'将核对当前必采项、最新修订、审阅及锁定状态，并保留完成记录。':'将按当前要求和修订追加核对依据，保留原完成日期与历史依据。'}</p>{confirm.action==='reverify'&&<p>原因：{reason}</p>}</CaptureConfirmation>}</section></>;
}
