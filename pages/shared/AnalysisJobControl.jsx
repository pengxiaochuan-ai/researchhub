import React,{useEffect,useRef,useState} from 'react';
import {Button} from './Components.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import {analysisUrl} from '../../src/formal-analysis-session.js';
import {analysisJobResultURL,analysisSnapshotKind,canRequestJobCancellation} from '../../src/analysis-job-session.js';

const status={queued:'等待计算',running:'正在分析',recovering:'正在恢复分析',cancelling:'正在停止',cancelled:'已停止',blocked:'分析受阻',failed:'分析失败',completed:'计算已结束，结果仍需核对'};
export default function AnalysisJobControl({start,session,branch,studyId,releaseBlocked=false,onComplete=()=>{},onDirty=()=>{}}){
 const [open,setOpen]=useState(null),[issue,setIssue]=useState(''),trigger=useRef(null),host=useRef(null),completed=useRef(null),c=start.checkpoint,j=start.job,p=session.view?.plan,v=session.view?.preview,fixed=start.snapshotId;
 const [note,setNote]=useState(''),[checking,setChecking]=useState(false);
 useEffect(()=>{
  if(open!=='release'||!note)return;
  function protect(event){event.preventDefault();event.returnValue='';}
  window.addEventListener('beforeunload',protect);
  return ()=>window.removeEventListener('beforeunload',protect);
 },[open,!!note]);
 const intent=useRef(null),pending=useRef(false);
 const child=analysisSnapshotKind(session.view?.source??session.view?.snapshot)==='child';
 const applicable=branch==='full'||p?.definition?.variables?.every(x=>['number','integer','boolean'].includes(x.valueType));
 const approved=p?.review?.decision==='approved';
 const quality=v?.evaluation,manifest=v?.manifest;
 const eligible=approved&&p.capabilities?.canReleaseSnapshot===true&&quality?.status==='review_required'&&
  quality.blockingCount===0&&!quality.blockingFingerprints?.length&&applicable&&!releaseBlocked;
 const allowed=branch!=='full'||session.capabilities?.canCreateRun===true;
 const busy=checking||start.busy||start.reading||!!session.releaseSync?.validating;
 const canPrepare=allowed&&start.ready&&!busy&&!session.blocked&&!start.dirty&&!start.confirming&&!child&&(fixed||eligible);
 const signature=JSON.stringify([start.scope,p?.planId,p?.contentHash,p?.review?.reviewId,p?.review?.sequence,v?.manifestHash,fixed]);
 const stale=intent.current&&(intent.current.signature!==signature||session.verified===false||!allowed||(!fixed&&!eligible));
 const needsReason=open==='release';
 const validReason=!!note.trim()&&note.length<=5000;
 useEffect(()=>{onDirty(!!start.dirty);return()=>onDirty(false);},[start.dirty,onDirty]);
 useEffect(()=>{if(start.accepted&&j&&!start.confirming&&!start.dirty&&!start.busy&&c?.createKey&&completed.current!==c.createKey){completed.current=c.createKey;setOpen(current=>current==='cancel'?current:null);intent.current=null;onComplete();}},[start.accepted,start.confirming,j?.id,c?.createKey,start.dirty,start.busy,onComplete]);
 async function prepare(){
  if(!canPrepare||pending.current)return;
  trigger.current=document.activeElement;
  pending.current=true;setChecking(true);setIssue('');
  try{
   const match=fixed?null:await session.releaseSync?.existingSnapshot?.();
   const id=fixed||match?.snapshot.basis.snapshotId;
   if(id)await start.core.prepareReleased(id,match);
   intent.current={signature};
   setNote('');setOpen(id?'fixed':'release');
  }catch(e){setIssue(e.message);}
  finally{pending.current=false;setChecking(false);}
 }
 function close(){
  if(busy||pending.current)return;
  if(start.confirming)start.core.cancel();
  intent.current=null;setNote('');setOpen(null);
 }
 async function confirm(){
  if(busy||pending.current)return;
  if(open==='cancel'){void start.core.requestCancellation();setOpen(null);return;}
  if(start.retryable){void start.core.continue();return;}
  if(start.requiresProof){void start.core.recover();return;}
  if(stale)return;
  if(open==='fixed'&&start.confirming){setOpen('recover');void start.core.confirm();return;}
  if(!needsReason||!canPrepare||!validReason)return;
  pending.current=true;setChecking(true);setIssue('');
  const launch=async()=>{
   await start.core.prepare({plan:p,preview:v,reason:note.trim()});
   setOpen('recover');setNote('');
   return start.core.confirm();
  };
  try{
   // Keep the cross-tab lock from the last source check through both writes.
   if(session.releaseSync){
    let entered=false;
    await session.releaseSync.guard(()=>{entered=true;return launch();});
    if(!entered)setIssue('未发起分析，请核对当前数据和已有放行记录。');
   }else await launch();
  }catch(e){setIssue(e.message);}
  finally{pending.current=false;setChecking(false);}
 }
 let rootURL=analysisUrl(studyId);try{const source=session.view?.source??session.view?.snapshot,root=source?.basis?.rootSnapshotId??source?.manifest?.rootSnapshotId,plan=source?.basis?.planId;if(root&&plan)rootURL=analysisUrl(studyId,{planId:plan,snapshotId:root});}catch{}
 const resultURL=analysisJobResultURL(j),unknown=!!c&&!start.accepted&&!start.confirming;
 const recoveryMessage=unknown&&c.pending==='create'&&c.snapshotId
  ? start.retryable?'数据已放行，暂未查到计算任务。继续时会先核对原请求，无需重新放行。':'数据已放行，计算任务是否受理仍待核对。'
  : unknown&&c.pending==='release'
   ? start.retryable?'暂未查到放行回执。继续时会先核对原请求。':'放行结果尚待核对，请勿重复提交。'
   : '';
 const showStart=!start.selectedJobId&&(fixed||approved)&&(!j||['completed','failed','cancelled','blocked'].includes(j.status)&&p)&&!unknown&&!child;
 const initial=needsReason||open==='fixed';
 const source=fixed?(session.view?.snapshot??session.view?.source)?.manifest:manifest;
 const summary=branch==='full'?source?.slices?.length!=null&&('整课题 · '+source.slices.length+' 组分析'):
  source&&source.subjectCount+' 名受试者 · '+source.rowCount+' 条观察 · '+(p?.definition?.pairedVisitCode?'配对变化':'描述统计');
 const pendingResult=branch==='ordinary'&&session.view?.run?.status==='needs_review'&&session.view.run.reviewStatus==='pending_review';
 const launchButton=<Button primary={!j&&!pendingResult} disabled={!canPrepare} onClick={()=>void prepare()}>{checking&&!open?'正在核对放行记录…':j?'重新开始分析':pendingResult?'重新计算':'开始分析'}</Button>;
 const label=open==='cancel'?'确认停止':start.retryable?'继续本次分析':start.requiresProof?'核对原结果':open==='fixed'?'确认开始分析':'确认放行并开始分析';
 return <section ref={host} tabIndex={-1} aria-label="确认数据并开始分析">
  {showStart&&<>
   {allowed&&(fixed||eligible)?(!j&&launchButton):
    !allowed?<p>需要分析运行权限，请联系研究负责人。</p>:
    !fixed&&v&&(!p.capabilities?.canReleaseSnapshot?<p>请由有放行权限的人员确认数据。</p>:
     !applicable?<p>当前字段不支持直接计算，请核对分析计划。</p>:
     releaseBlocked?<p>请先核对受试者编号和原件。</p>:<p>请先处理数据质量问题，再开始分析。</p>)}
  </>}
  {start.selectedJobId&&start.reading&&!j&&<p role="status">正在读取分析状态…</p>}{start.busy&&!open&&<p role="status">{start.phase||'正在核对本次分析…'}</p>}{child&&<p>此数据属于整课题分析。<a href={rootURL}>返回整课题分析</a></p>}{branch==='full'&&!j&&!fixed&&!session.view?.group&&p?.review?.decision==='approved'&&!v&&!session.view?.sourceError&&<p role="status">正在核对当前分析数据…</p>}{!open&&(issue||start.error)&&<p role="alert">{issue||start.error}</p>}{start.releaseConfirmed&&!j&&<p>当前数据已放行。</p>}{unknown&&<><p role="status">{recoveryMessage||'本次分析操作尚待核对，原记录已保留。'}</p>{start.returnURL&&<a href={start.returnURL}>返回原分析页面</a>}<Button disabled={start.busy||start.reading} onClick={()=>{trigger.current=document.activeElement;setOpen('recover');void start.core.recover();}}>核对上次分析结果</Button>{start.retryable&&<Button primary disabled={start.busy||start.reading} onClick={()=>{trigger.current=document.activeElement;setOpen('recover');}}>继续本次分析</Button>}</>}{j&&<><p role="status">{status[j.status]}{!j.serviceAvailable?'，分析服务暂不可用，原任务已保留':''}</p><p>已生成 {j.progress.published} 项 · {j.status==='cancelled'?'未执行':'未生成'} {j.progress.unfinished} 项 · 失败 {j.progress.failed} 项{j.progress.cancelled>0?' · 已停止 '+j.progress.cancelled+' 项':''}{j.progress.needsInput>0?' · 其中 '+j.progress.needsInput+' 项需补充资料':''}</p>{j.issue&&<p role="alert">{j.issue.message}</p>}<div className="ep-actions"><Button disabled={start.busy||start.reading} onClick={()=>void start.core.poll()}>重新读取分析状态</Button>{canRequestJobCancellation(j)&&!start.cancelCheckpoint&&<Button disabled={start.busy||start.reading} onClick={()=>{trigger.current=document.activeElement;setOpen('cancel');}}>停止尚未完成的分析</Button>}</div><p><a href={analysisUrl(studyId,{jobId:j.id})}>查看本次分析状态</a>{resultURL&&<> · <a href={resultURL}>查看已生成结果与审核状态</a></>}</p></>}{start.cancelCheckpoint&&<><Button disabled={start.busy||start.reading} onClick={()=>void start.core.recoverCancellation()}>核对上次停止结果</Button>{start.cancelRetryable&&canRequestJobCancellation(j)&&start.cancelCheckpoint.jobId===j.id&&<Button disabled={start.busy||start.reading} onClick={()=>void start.core.continueCancellation()}>继续本次停止请求</Button>}</>}
  {showStart&&j&&allowed&&(fixed||eligible)&&<details className="fa-separate">
   <summary>需要重新分析？</summary>{launchButton}
  </details>}
  {open&&<ConfirmDialog title={open==='cancel'?'停止尚未完成的分析':initial?'开始分析':'本次分析'}
    danger={open==='cancel'} confirmLabel={busy?'正在核对…':label} busy={busy}
    confirmDisabled={initial?!!stale||(needsReason?!validReason||!canPrepare:!start.confirming):open==='recover'&&!start.requiresProof&&!start.retryable}
    cancelLabel={unknown?'暂时返回':'取消'} returnFocus={trigger.current} fallbackFocus={host.current} onCancel={close} onConfirm={confirm}>
    {open==='cancel'&&<p>将停止尚未完成的分析，已生成结果保留。停止需要等待当前计算结算。</p>}
    {initial&&(!stale?<><p>{summary}</p>
     {quality?.warningCount>0&&<p>本次有 {quality.warningCount} 项告警，请核对后再确认。</p>}
     <p>{needsReason?'确认后将固定当前数据并开始计算。':'本次数据已放行，直接使用已核对的固定快照计算。'}结果仍需独立审核。</p>
     {needsReason&&<label className="ep-label">放行理由（必填）
      <textarea aria-label="本次分析放行理由" required maxLength={5000} disabled={busy} value={note} onChange={e=>setNote(e.target.value)}/>
     </label>}</>:<p role="alert">计划或数据已变化，请返回重新核对。</p>)}
    <p role="status">{session.releaseSync?.validating?'正在核对来源与放行记录…':open==='recover'&&!busy&&recoveryMessage?recoveryMessage:!initial||busy?start.phase:''}</p>
    {(issue||start.error||session.error)&&<p role="alert">{session.error||issue||start.error}</p>}
  </ConfirmDialog>}
 </section>;
}
