import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Button} from './Components.jsx';
import {MaterialDialog} from './ReportAssetQaPanel.jsx';
import {createAssetCatalogClient} from '../../src/research-assets-catalog-client.js';
import {materialApprovalPath,materialRevocationPath,materialStatusPath,notifyReportAccess} from '../../src/report-asset-qa.js';

const states={pending:'待审核',approved:'已批准',revoked:'已撤销',expired:'已到期'};
export default function ReportMaterialReview({report,user,blocked}){
 const {studyId,artifactId,studyGroupId,researchProjectId}=report;
 const api=useMemo(()=>createAssetCatalogClient({user,scope:{studyGroupId,researchProjectId}}),
  [user.tenantId,user.accountId,user.authVersion,studyGroupId,researchProjectId]);
 const [value,setValue]=useState(null),[dialog,setDialog]=useState(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const turn=useRef(0),pending=useRef(false);
 useEffect(()=>()=>{turn.current++;},[api]);
 const material=value?.material;
 async function check(fields){
  if(pending.current||blocked)return;
  const token=++turn.current;
  pending.current=true;setBusy(true);setMessage('');
  const approve=dialog?.action==='approve';
  let interrupted=false;
  try{
   if(fields){
    const path=approve?materialApprovalPath(artifactId,studyId):materialRevocationPath(material.eventId);
    try{await api.post(path,{...fields,requestKey:crypto.randomUUID()});}
    catch(e){
     if(e.status>=400&&e.status<500&&![408,409].includes(e.status)){
      if(token===turn.current){
       if(e.status!==400){setValue(null);setDialog(null);}
       setMessage(e.message);
      }
      return;
     }
     interrupted=true;
    }
    notifyReportAccess();
   }
   if(token!==turn.current)return;
   setDialog(null);setValue(null);
   const fresh=await api.get(materialStatusPath(artifactId,studyId));
   if(token!==turn.current)return;
   const m=fresh.material;
   if(fresh.studyId!==studyId||m?.reportId!==artifactId||m.version!==1||!Object.hasOwn(states,m.state)||!Number.isSafeInteger(m.revision))throw Error();
   setValue({...fresh,title:report.title});
   if(interrupted)setMessage(m.revision>material.revision&&m.state===(approve?'approved':'revoked')
    ?'已核对到最新状态，无需重复提交。':'上次提交结果尚未确认，请先核对最新状态。');
  }catch{
   if(token===turn.current)setMessage(fields?'暂时无法确认提交结果，请重新核对用途状态。':'暂时无法读取材料用途，请重试。');
  }finally{pending.current=false;if(token===turn.current)setBusy(false);}
 }
 return <section className="fr-section" aria-label="报告 AI 材料用途">
  {material&&<p>AI 材料用途 · {states[material.state]}{material.expiresAt&&' · 截止 '+new Date(material.expiresAt).toLocaleString('zh-CN')}</p>}
  <div className="fr-actions">
   {material?.canApprove&&<Button disabled={busy||blocked} onClick={e=>setDialog({action:'approve',trigger:e.currentTarget})}>审核材料用途</Button>}
   {material?.canRevoke&&<Button disabled={busy||blocked} onClick={e=>setDialog({action:'withdraw',trigger:e.currentTarget})}>撤销材料许可</Button>}
   <Button disabled={busy||blocked} onClick={()=>check()}>{busy?'正在核对…':material?'重新核对用途状态':'核对 AI 材料用途'}</Button>
  </div>
  {!dialog&&message&&<p role="status">{message}</p>}
  {dialog&&value&&!blocked&&<MaterialDialog dialog={dialog} value={value} busy={busy} error={message} onClose={()=>setDialog(null)} onRefresh={()=>check()} onSubmit={check}/>}
 </section>;
}
