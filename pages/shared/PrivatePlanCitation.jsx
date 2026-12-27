import React,{useEffect,useRef,useState} from 'react';
import {Button} from './Components.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import {makeCatalogAssetUrl} from '../../src/research-assets-catalog-session.js';

export default function PrivatePlanCitation({profile,projectId,plan,client,busy,dirty,onSave}){
 const [visible,setVisible]=useState(false),[source,setSource]=useState(null),[assets,setAssets]=useState(null),[asset,setAsset]=useState(null);
 const [parts,setParts]=useState(null),[selection,setSelection]=useState(null),[preview,setPreview]=useState(null);
 const [loading,setLoading]=useState(false),[message,setMessage]=useState(''),[confirm,setConfirm]=useState(false);
 const serial=useRef(0),trigger=useRef(null);
 const projects=(profile.studyGroups??[]).flatMap(g=>(g.researchProjects??[]).filter(p=>p.id!==projectId).map(p=>({studyGroupId:g.id,researchProjectId:p.id,label:(g.name?g.name+' · ':'')+p.name})));
 const scope=p=>({studyGroupId:p.studyGroupId,researchProjectId:p.researchProjectId});
 function reset(){
  serial.current++;setLoading(false);setVisible(false);setSource(null);setAssets(null);setAsset(null);setParts(null);setSelection(null);setPreview(null);setConfirm(false);
 }
 useEffect(()=>{
  const changed=()=>{reset();setMessage('');};
  const hidden=()=>{if(document.hidden)changed();};
  window.addEventListener('qiyan:user-change',changed);
  document.addEventListener('visibilitychange',hidden);
  return()=>{serial.current++;window.removeEventListener('qiyan:user-change',changed);document.removeEventListener('visibilitychange',hidden);};
 },[]);
 useEffect(()=>{
  if(!visible&&!preview)return;
  const expires=Math.min(...[preview?.expiresAt,...(assets??[]).map(a=>a.expiresAt)].filter(Boolean).map(Date.parse));
  if(!Number.isFinite(expires))return;
  const timer=setTimeout(()=>{reset();setMessage('引用期限已到，请重新核对。');},Math.max(0,expires-Date.now()));
  return()=>clearTimeout(timer);
 },[visible,preview,assets]);
 async function read(input,next){
  const ticket=++serial.current;setMessage('');setPreview(null);setSelection(null);setLoading(true);setConfirm(false);
  try{
   const value=await client.post('/research-plan-drafts/'+plan.id+'/private-report-preview',{baseVersionNo:plan.version,...input});
   if(serial.current!==ticket)return;
   if(value.expiresAt&&Date.parse(value.expiresAt)<=Date.now())throw Error('引用期限已到，请重新核对。');
   next(value);
  }catch(e){if(serial.current===ticket){reset();setMessage(e.message);}}
  finally{if(serial.current===ticket)setLoading(false);}
 }
 function chooseSource(p){
  setAssets(null);setParts(null);setAsset(null);setSource(p);
  if(!p){serial.current++;setPreview(null);setSelection(null);return;}
  void read({selection:scope(p)},x=>setAssets(x.options));
 }
 function chooseAsset(item){
  setAsset(item);setParts(null);
  if(!item){serial.current++;setPreview(null);setSelection(null);return;}
  void read({selection:{...scope(source),assetId:item.assetId,version:item.version}},x=>setParts(x.parts));
 }
 function choosePart(fragmentId){
  if(!fragmentId){serial.current++;setPreview(null);setSelection(null);return;}
  const ref={...scope(source),assetId:asset.assetId,version:asset.version,fragmentId};
  void read({selection:ref},value=>{setSelection(ref);setPreview(value);});
 }
 const locked=busy||loading;
 return <div className="stack">
  {Array.from({length:plan.privateReportCount},(_,i)=><Button key={i} disabled={locked} onClick={()=>{reset();void read({savedIndex:i},setPreview);}}>核对已引用报告片段 {i+1}</Button>)}
  {!visible&&projects.length>0&&<Button disabled={locked} onClick={()=>{reset();setMessage('');setVisible(true);if(projects.length===1)chooseSource(projects[0]);}}>引用本人其他研究的报告</Button>}
  {visible&&<>
   <label>来源研究<select disabled={locked} value={source?.researchProjectId??''} onChange={e=>chooseSource(projects.find(x=>x.researchProjectId===e.target.value))}><option value="">选择来源研究</option>{projects.map(p=><option key={p.researchProjectId} value={p.researchProjectId}>{p.label}</option>)}</select></label>
   {assets?.length===0&&<p>暂无可引用的报告。请核对该版是否已独立审核并仅向本人限期发布。</p>}
   {!!assets?.length&&<label>已审核报告<select disabled={locked} value={asset?.assetId??''} onChange={e=>chooseAsset(assets.find(a=>a.assetId===e.target.value))}><option value="">选择已审核报告</option>{assets.map(x=><option key={x.assetId} value={x.assetId}>{x.title} · 资产 v{x.version}</option>)}</select></label>}
   {parts&&<label>引用片段<select disabled={locked} value={selection?.fragmentId??''} onChange={e=>choosePart(e.target.value)}><option value="">选择原文位置</option>{parts.map(x=><option key={x.id} value={x.id}>{x.headingPath.join(' / ')} 第{x.startLine}–{x.endLine}行</option>)}</select></label>}
  </>}
  {loading&&<p role="status">正在核对报告与引用许可…</p>}
  {message&&<p role="alert">{message}</p>}
  {preview&&<>
   <p>{preview.projectName} · <a href={makeCatalogAssetUrl(preview,preview.assetId,preview.version)} target="_blank" rel="noopener noreferrer">{preview.title} · 资产 v{preview.version}</a> · 原报告 v{preview.reportVersion} · 第{preview.startLine}–{preview.endLine}行</p>
   <blockquote className="plan-reading" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{preview.quote}</blockquote>
   <p>{preview.purpose}。{preview.limitations}。有效至 {new Date(preview.expiresAt).toLocaleString()}。</p>
   {selection&&(dirty?<p>请先保存当前修改。</p>:<Button primary disabled={locked} onClick={e=>{trigger.current=e.currentTarget;setConfirm(true);}}>引用到当前方案</Button>)}
  </>}
  {(visible||preview)&&<Button disabled={busy} onClick={reset}>收起报告引用</Button>}
  {confirm&&selection&&preview&&<ConfirmDialog title="将片段引用到当前方案？" returnFocus={trigger.current} confirmLabel="保存引用" busy={busy} confirmDisabled={dirty||locked}
    onCancel={()=>setConfirm(false)} onConfirm={()=>{if(!dirty&&!locked){reset();void onSave('private-report-citations',{selection,proof:preview.proof});}}}>
   <p>《{preview.title}》第{preview.startLine}–{preview.endLine}行将引用到《{plan.title}》的新草稿版本。仅保存来源，查看时需核对原授权。不会复制正文、向他人共享或发送给 AI。</p>
   {plan.preparation?.status==='current'&&<p>保存新版本后需重新核对执行准备。</p>}
  </ConfirmDialog>}
 </div>;
}
