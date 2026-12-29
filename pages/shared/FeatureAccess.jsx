import React,{useEffect,useRef,useState} from 'react';
import {createGovernanceUsersClient} from '../../src/governance-users-session.js';
import {getPlatformUser} from '../../src/platform-user.js';
import {projectPreparationHash} from '../../src/project-preparation-session.js';
import {Button} from './Components.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import './feature-access.css';

const api=createGovernanceUsersClient();
const labels={grant:'补齐权限',revoke:'撤回授权'};
function matches(receipt,operation){
 return receipt?.requestKey===operation.requestKey&&receipt.accountId===operation.accountId&&receipt.action===operation.action;
}

function actor(user){
 return user?.authenticated&&user.id&&Number.isSafeInteger(user.authVersion)
  ?JSON.stringify([user.id,user.authVersion]):null;
}

export default function FeatureAccess(props){
 const [identity,setIdentity]=useState(()=>actor(getPlatformUser()));
 useEffect(()=>{
  const changed=e=>setIdentity(actor(e.detail));
  const clear=()=>setIdentity(null);
  window.addEventListener('qiyan:user-change',changed);
  window.addEventListener('qiyan:auth-changed',clear);
  return ()=>{
   window.removeEventListener('qiyan:user-change',changed);
   window.removeEventListener('qiyan:auth-changed',clear);
  };
 },[]);
 if(!identity)return null;
 const storageKey='rh-feature-access:'+JSON.stringify([identity,props.studyGroupId,props.researchProjectId]);
 return <AccessPanel key={storageKey} {...props} storageKey={storageKey} identity={identity}/>;
}

function AccessPanel({preparation,studyGroupId,researchProjectId,onChanged,storageKey,identity}){
 const path='studies/'+encodeURIComponent(researchProjectId)+'/feature-access';
 const [data,setData]=useState(null),[draft,setDraft]=useState(null),[reason,setReason]=useState('');
 const [notice,setNotice]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [pending,setPending]=useState(null),[retry,setRetry]=useState(false);
 const active=useRef(true),inFlight=useRef(false),summary=useRef(null),trigger=useRef(null);
 function live(){return active.current&&actor(getPlatformUser())===identity;}
 function forget(operation){
  const stored=JSON.parse(sessionStorage.getItem(storageKey)||'null');
  if(stored?.requestKey===operation.requestKey)sessionStorage.removeItem(storageKey);
 }
 useEffect(()=>{
  active.current=true;
  try{
   const saved=JSON.parse(sessionStorage.getItem(storageKey)||'null');
   if(saved){
    const {accountId,requestKey,version,action,bodyHash}=saved;
    if(!Object.hasOwn(labels,action)||![accountId,requestKey,version,bodyHash].every(v=>typeof v==='string'&&v.length))
     throw Error();
    const original={studyGroupId,accountId,requestKey,version,action,bodyHash};
    setPending(original);
    summary.current.parentElement.open=true;
    void run(original);
   }
  }catch{setError('无法读取原授权记录，请先核对名单。');}
  return ()=>{active.current=false;};
 },[storageKey]);
 async function list(operation){
  const query=new URLSearchParams({studyGroupId});
  if(operation)query.set('requestKey',operation.requestKey);
  const result=await api.request(path+'?'+query);
  if(result?.group?.id!==studyGroupId||result.project?.id!==researchProjectId||!Array.isArray(result.items))
   throw Error('研究范围有变化，请刷新后核对。');
  return result;
 }
 function complete(operation){
  forget(operation);
  setDraft(null);setPending(null);setReason('');setData(null);
  setNotice(operation.action==='grant'?'已补齐课题组权限。':'已撤回授权，恢复原角色。');
  if(preparation&&operation.action==='grant')summary.current.parentElement.open=false;
  onChanged?.(operation.action);
 }
 async function run(operation,write=false){
  if(!live()||inFlight.current)return;
  inFlight.current=true;setBusy(true);setError('');setRetry(false);setNotice('');
  let unresolved=operation;
  try{
   if(write){
    const {accountId,requestKey,version,action}=operation;
    const body={studyGroupId,accountId,requestKey,version,action,reason:operation.reason??reason.trim()};
    const bodyHash=await projectPreparationHash(body);
    if(!live())return;
    if(operation.bodyHash&&bodyHash!==operation.bodyHash){
     setRetry(true);setError('请填写原变更原因后再重试。');return;
    }
    try{
     sessionStorage.setItem(storageKey,JSON.stringify({accountId,requestKey,version,action,bodyHash}));
    }catch{setError('无法保留本次操作记录，未提交。请检查浏览器存储。');return;}
    try{
     const receipt=await api.request(path,{method:'POST',body});
     if(!live())return;
     if(matches(receipt,operation)){
      complete(operation);
      if(preparation&&operation.action==='grant')return;
      unresolved=null;
     }
    }catch(e){
     if(!live())return;
     if(!e.unknown){
      forget(operation);
      setPending(null);setDraft(null);setData(null);setReason('');setError(e.message);
      return;
     }
    }
   }
   if(!live())return;
   if(unresolved){
    setPending(operation);setNotice('正在核对上次操作…');
   }
   const result=await list(unresolved);
   if(!live())return;
   if(unresolved){
    if(matches(result.receipt,operation)){
     complete(operation);
     if(preparation&&operation.action==='grant')return;
    }
    else if(result.receipt===null){
     const current=result.items.find(row=>row.accountId===operation.accountId);
     if(current?.action===operation.action&&current.version===operation.version){
      setRetry(true);setNotice(operation.reason?'未查到回执。可以重试原操作。':'未查到回执。请核对原操作并填写相同的变更原因后重试。');
     }else{
      forget(operation);setPending(null);setDraft(null);setReason('');
      setNotice('未查到回执，人员权限已有变化。请核对最新名单。');
     }
    }else throw Error('暂时无法确认操作结果。');
   }
   setData(result);
  }catch(e){
   if(!live())return;
   if(unresolved)setNotice('');
   if(!unresolved||e.status===401||e.status===403){
    setData(null);setDraft(null);setReason('');setPending(null);
   }
   setError(unresolved?'结果待核对，请勿重复授权。':write?'名单暂时无法读取，请刷新名单。':e.message);
  }finally{
   inFlight.current=false;
   if(live())setBusy(false);
  }
 }
 function open(event,row){
  trigger.current=event.currentTarget;
  setDraft(row);setReason('');setNotice('');setError('');
 }
 function confirm(){
  if(pending){void run(pending,retry);return;}
  const {accountId,action,version}=draft;
  void run({studyGroupId,accountId,action,version,requestKey:crypto.randomUUID(),reason:reason.trim()},true);
 }
 // In preparation, the governance list can also contain departed members.
 // Only show names in the latest study preflight. Never infer membership from a grant.
 const checks=preparation?.checks;
 const visible=checks&&new Set(checks.map(person=>person.id));
 const rows=data?.items.filter(row=>!preparation||(row.active&&visible?.has(row.accountId)))??[];
 const needsGrant=checks?.some(person=>!person.eligible&&!person.review);
 const expand=Boolean(preparation?.blocked&&needsGrant&&(!preparation.collectorId||visible.has(preparation.collectorId)));
 const focused=rows.find(row=>row.accountId===preparation?.collectorId);
 const signature=JSON.stringify(checks);
 useEffect(()=>{
  if(expand)summary.current.parentElement.open=true;
 },[expand]);
 useEffect(()=>{
  if(!preparation||draft||pending||busy)return;
  if(summary.current.parentElement.open)void run();
  else setData(null);
 },[signature]);
 const feedback=<>
  {notice&&<p role="status">{notice}</p>}
  {error&&<p role="alert">{error}</p>}
 </>;
 return <details hidden={Boolean(preparation&&!preparation.showAccess&&!pending&&!draft&&!notice&&!error)} className="feature-access" onToggle={e=>{
  if(e.currentTarget.open&&!pending&&!data)void run();
 }}>
  <summary ref={summary}>{preparation?(needsGrant?'核对并补齐采集权限':'管理采集权限'):'多模态采集授权'}</summary>
  {!draft&&feedback}
  {!draft&&pending&&<>
   <Button disabled={busy} onClick={()=>run(pending)}>核对上次操作</Button>
   {retry&&<Button disabled={busy} onClick={event=>{
    trigger.current=event.currentTarget;
    setDraft(data.items.find(row=>row.accountId===pending.accountId));setReason(pending.reason??'');
   }}>查看原操作</Button>}
  </>}
  {!pending&&(!preparation||error||!data)&&<Button disabled={busy} onClick={()=>run()}>{busy?'正在核对…':'刷新名单'}</Button>}
  {data&&<>
   {!preparation&&<p>{data.group.name} · {data.project.name}</p>}
   {!rows.length&&<p>暂无可核对的普通研究成员。请先在用户与权限中核对研究成员。</p>}
   {(expand&&focused?[focused]:rows).map(row=><div key={row.accountId} className="feature-access-person">
    <div>
     <strong>{row.displayName}</strong>{!preparation&&' · '+row.email}
     {!(expand&&focused)&&<p>{!row.active?'当前研究成员关系未生效':row.missing.length?'待补齐 '+row.missing.join('、'):'采集与分析权限已具备'}</p>}
     {!row.agentReady&&<p>请另行核对岐研 AI 附件工具权限。</p>}
     {row.active&&row.agentReady&&!row.action&&row.missing.length>0&&<p>无法直接补齐，请核对成员的原角色。</p>}
    </div>
    {labels[row.action]&&<Button disabled={busy||!!pending} onClick={event=>open(event,row)}>{labels[row.action]}</Button>}
   </div>)}
  </>}
  {draft&&data&&<ConfirmDialog title={labels[draft.action]} returnFocus={trigger.current} fallbackFocus={summary.current}
   confirmLabel={pending?retry?'重试原操作':'核对上次操作':'确认'+labels[draft.action]} danger={draft.action==='revoke'}
   busy={busy} confirmDisabled={(!pending||retry)&&!reason.trim()} onConfirm={confirm} onCancel={()=>{setDraft(null);setReason('');}}>
   <p>{draft.displayName} · {draft.email}</p>
   <p>变更适用于“{data.group.name}”中该成员当前及以后有权参加的研究。</p>
   {draft.action==='grant'?<>
    <p>补齐{draft.missing.join('、')}。</p>
    <p>不会授予管理员身份或岐研 AI 附件工具权限。</p>
   </>:<p>恢复原角色，后续原件归档、特征提取与统计分析可能中断。</p>}
   <label>变更原因<textarea rows={2} disabled={busy||Boolean(pending&&(!retry||pending.reason))} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>
   {feedback}
  </ConfirmDialog>}
 </details>;
}
