import React,{useEffect,useRef,useState} from 'react';
import {AIPanel,Button} from './Components.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import {notifyReportAccess,reportQaPath,reportQaHref,materialApprovalPath,materialRevocationPath} from '../../src/report-asset-qa.js';

function statusText(value){
 if(value.canSearch)return '已允许本人基于本研究报告问答。';
 if(value.material?.state==='expired')return '材料许可已到期，当前无法提问。';
 if(value.material?.state==='pending')return value.material.canApprove?'请先审核本版报告的材料用途，再单独启用本人问答。':'材料用途待审核，请联系研究审核人员。';
 if(value.material?.state==='revoked')return '材料许可已撤销，当前无法提问。';
 if(value.state==='expired')return '本报告的AI用途已到期。';
 if(value.canRevoke)return '材料许可已变化，请先撤销原AI用途，再重新启用。';
 if(value.state==='revoked')return '本报告的AI用途已撤销。';
 return '仅用于本人在当前研究中的报告问答。';
}
export function MaterialDialog({dialog,value,busy,error,onClose,onSubmit,onRefresh}){
 const {material}=value,approve=dialog.action==='approve',fixed=material.state==='revoked';
 const [rightsEvidence,setEvidence]=useState(material.rightsEvidence??''),[evidenceRef,setRef]=useState(material.evidenceRef??''),[reason,setReason]=useState('');
 const input={expectedRevision:material.revision,reason:reason.trim()};
 if(approve)Object.assign(input,{version:material.version,rightsEvidence:rightsEvidence.trim(),evidenceRef:evidenceRef.trim()});
 return <ConfirmDialog title={approve?'审核材料用途':'撤销材料许可？'} returnFocus={dialog.trigger} busy={busy} danger={!approve}
  confirmLabel={approve?'批准材料用途':'撤销材料许可'} onCancel={onClose} onConfirm={()=>onSubmit(input)}
  confirmDisabled={!input.reason||approve&&(!input.rightsEvidence||!input.evidenceRef)}>
  <p>{value.title} · 来源报告第 {material.version} 版</p>
  <p>{approve?'请确认材料允许用于本研究的固定报告问答。个人问答需另行启用。':'撤销后，依赖本材料的问答和受限引用将停止。原报告和资产保持不变。'}</p>
  {approve&&<p>{fixed?'沿用原依据和到期时间。':'材料许可自首次批准起有效 7 天。'}</p>}
  <div className="stack">
   {approve&&<>
    <label className="stack">材料使用依据<input required readOnly={fixed} disabled={busy} maxLength={4000} value={rightsEvidence} onChange={e=>setEvidence(e.target.value)}/></label>
    <label className="stack">依据出处<input required readOnly={fixed} disabled={busy} maxLength={160} value={evidenceRef} onChange={e=>setRef(e.target.value)}/></label>
   </>}
   <label className="stack">{approve?'审核意见':'撤销原因'}<input required disabled={busy} maxLength={2000} value={reason} onChange={e=>setReason(e.target.value)}/></label>
  </div>
  {error&&<><p role="alert">{error}</p><Button disabled={busy} onClick={onRefresh}>重新核对用途状态</Button></>}
 </ConfirmDialog>;
}
export default function ReportAssetQaPanel({asset,scope,user,api,blocked,onAccessLost,pendingRef,canOpen}){
 const [value,setValue]=useState(null),[error,setError]=useState(''),[tick,setTick]=useState(0),[busy,setBusy]=useState(false),[confirm,setConfirm]=useState(null);
 const turn=useRef(0),pending=useRef(false),request=useRef(null),apiRef=useRef(api);apiRef.current=api;
 pendingRef.current=()=>pending.current;
 function refresh(){setConfirm(null);setValue(null);setError('');setTick(x=>x+1);}
 useEffect(()=>{
  const token=++turn.current;setValue(null);setConfirm(null);setBusy(false);setError('');
  if(blocked)return;
  apiRef.current.get(reportQaPath(asset.id,asset.version)).then(v=>{
   if(token===turn.current){setValue(v);request.current=null;}
  }).catch(e=>{if(token===turn.current){setError(e.message);if([401,403].includes(e.status))onAccessLost?.(e);}});
  return()=>{turn.current++;};
 },[asset.id,asset.version,scope.studyGroupId,scope.researchProjectId,user.accountId,user.authVersion,blocked,tick]);
 async function write(action,fields){
  if(pending.current||blocked||!value||!canOpen())return;
  const path=action==='approve'?materialApprovalPath(value.material.reportId,value.studyId)
   :action==='withdraw'?materialRevocationPath(value.material.eventId)
   :'/research-assets/'+asset.id+'/versions/'+asset.version+'/ai-consents';
  const input=fields??{action,expectedConsentRevision:value.consentRevision},signature=JSON.stringify([path,input]);
  if(request.current&&request.current.signature!==signature){setError('请先核对上次用途操作的结果。');return;}
  request.current??={signature,body:{...input,requestKey:crypto.randomUUID()}};
  pending.current=true;setBusy(true);const token=turn.current;setError('');
  try{await apiRef.current.post(path,request.current.body);notifyReportAccess();if(token===turn.current){request.current=null;refresh();}}
  catch(e){if(token===turn.current){
   setError(e.message+' 请先重新核对用途状态。');
   if(e.status===400)request.current=null;
   if([401,403].includes(e.status)){setValue(null);setConfirm(null);onAccessLost?.(e);}
  }}finally{pending.current=false;if(token===turn.current)setBusy(false);}
 }
 function open(action,e){if(!busy&&!blocked&&canOpen())setConfirm({action,trigger:e.currentTarget});}
 const material=value?.material,disabled=busy||blocked;
 return <><AIPanel title="AI 资产解读" action={value?.canSearch?'基于本研究报告提问':value?.canGrant?'启用本研究问答':material?.canApprove?'审核材料用途':'基于本研究报告提问'}
  actionDisabled={disabled||!value||!value.canSearch&&!value.canGrant&&!material?.canApprove}
  onAction={e=>value.canSearch?location.assign(reportQaHref(scope,asset.id,asset.version)):value.canGrant?void write('grant'):open('approve',e)}>
  <div className="form-block asset-ai-content">
   {error&&!confirm&&<p role="alert">{error}</p>}
   {!value?<p role="status">{error?'当前AI用途状态无法核对。':'正在核对报告AI用途…'}</p>:<>
    <p role="status">{statusText(value)}</p>
    {material?.expiresAt&&<p>材料许可截止 {new Date(material.expiresAt).toLocaleString('zh-CN',{hour12:false})}</p>}
    {value.expiresAt&&<p>个人许可截止 {new Date(value.expiresAt).toLocaleString('zh-CN',{hour12:false})}</p>}
    <p>问答仅引用此固定版。合成研究结果不作为临床结论。</p>
    {value.canRevoke&&<Button disabled={disabled} onClick={e=>open('revoke',e)}>撤销AI用途</Button>}
    {material?.canRevoke&&<Button disabled={disabled} onClick={e=>open('withdraw',e)}>撤销材料许可</Button>}
   </>}
   <Button disabled={disabled||(!value&&!error)} onClick={refresh}>重新核对用途状态</Button>
  </div>
 </AIPanel>
 {confirm&&value&&!blocked&&(confirm.action==='revoke'
  ?<ConfirmDialog title="撤销本报告的AI用途？" returnFocus={confirm.trigger} busy={busy} confirmLabel="撤销AI用途" onCancel={()=>setConfirm(null)} onConfirm={()=>void write('revoke')}><p>将停止后续问答及受限引用读取，已自行复制的内容无法追回。原报告和资产保持不变。</p>{error&&<p role="alert">{error}</p>}</ConfirmDialog>
  :<MaterialDialog dialog={confirm} value={value} busy={busy} error={error} onClose={()=>setConfirm(null)} onSubmit={input=>void write(confirm.action,input)} onRefresh={refresh}/>)}
 </>;
}
