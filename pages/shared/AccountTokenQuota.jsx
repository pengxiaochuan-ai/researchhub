import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Button} from './Components.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import {createHubBillingClient} from '../../src/hub-billing-session.js';

import {quotaInputError,quotaDescription} from '../../src/account-quota-form.js';

const formatTokens=value=>BigInt(value).toLocaleString('zh-CN');
const labels={daily:'保存每日上限',grant:'分配 Token',reclaim:'回收 Token'};

export default function AccountTokenQuota({account,onClose,returnFocus}){
 const api=useMemo(()=>createHubBillingClient(),[]);
 const live=useRef(true),writing=useRef(false);
 const [quota,setQuota]=useState(null),[busy,setBusy]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [action,setAction]=useState('daily'),[daily,setDaily]=useState(false),[limit,setLimit]=useState(''),[amount,setAmount]=useState(''),[reason,setReason]=useState('');
 const [pending,setPending]=useState(null);
 function show(value){setQuota(value);setDaily(value.dailyLimit!==null);setLimit(value.dailyLimit??'');}
 async function load(){
  setBusy(true);setError('');
  try{const value=await api.accountQuota(account.id);if(live.current)show(value);}
  catch(e){if(live.current)setError(e.message);}
  finally{if(live.current)setBusy(false);}
 }
 useEffect(()=>{live.current=true;void load();return()=>{live.current=false;api.invalidate();};},[account.id,api]);
 const tokens=action==='daily'?(daily?limit:null):amount;
 const issue=quota&&!pending?quotaInputError(action,tokens,quota):'';
 const valid=!issue;
 const itemProps={'aria-invalid':!!issue,'aria-describedby':issue?'gu-quota-error':undefined};
 async function save(){
  if(writing.current||!quota||(!pending&&(!valid||!reason.trim())))return;
  const input=pending??{action,tokens,reason,requestKey:crypto.randomUUID(),expectedVersion:quota.version};
  writing.current=true;setBusy(true);setError('');setNotice('');
  try{const value=await api.updateAccountQuota(account.id,input);if(live.current){show(value);setPending(null);setReason('');setAmount('');setNotice('Token 配额已更新。');}}
  catch(e){if(live.current){setPending(e.uncertain?input:null);setError(e.message);if(e.status===409){setQuota(null);}}}
  finally{writing.current=false;if(live.current)setBusy(false);}
 }
 return <ConfirmDialog title="Token 配额" returnFocus={returnFocus} onCancel={onClose} onConfirm={save}
  confirmLabel={pending?'核对并重试原操作':labels[action]} cancelLabel="关闭" danger={action==='reclaim'} busy={busy}
  confirmDisabled={!quota||(!pending&&(!valid||!reason.trim()))}>
  <div className="gu-quota">
  <header className="gu-quota-account">
   <strong>{account.displayName}</strong>
   <span>{account.email}</span>
  </header>
  {error&&<p role="alert">{error}</p>}
  {notice&&<p role="status">{notice}</p>}
  {!quota&&!busy&&<Button onClick={load}>重新读取</Button>}
  {busy&&!quota&&<p role="status">正在读取 Token 配额…</p>}
  {quota&&<>
   <section className="gu-quota-summary" aria-label="额度概况">
    <p className="gu-quota-balance"><span>当前可用</span><strong>{formatTokens(quota.effective)}</strong><span>Token</span></p>
    <p className="gu-quota-note">{quotaDescription(quota)}</p>
    <dl className="gu-quota-metrics">
     {[
      ...(quota.inheritsTenant?[]:[['账号净分配',quota.allocated]]),['账号已用',quota.used],['账号已预留',quota.reserved],
      ...(quota.tenantRemaining!=null?[['租户余额',quota.tenantRemaining]]:[]),
      ['账号可回收',quota.reclaimable],['租户可分配',quota.distributable],
      ...(quota.dailyLimit!==null?[['每日上限',quota.dailyLimit],['今日已用',quota.dailyUsed],['每日剩余',quota.dailyRemaining]]:[]),
     ].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{formatTokens(value)}</dd></div>)}
    </dl>
   </section>
   <div className="gu-quota-form">
   <label>调整方式<select value={action} disabled={busy||!!pending} onChange={e=>{setAction(e.target.value);setError('');setNotice('');}}>
    <option value="daily">每日上限</option><option value="grant">分配累计额度</option><option value="reclaim" disabled={quota.reclaimable==='0'}>{quota.reclaimable==='0'?'暂无可回收额度':'回收累计额度'}</option>
   </select></label>
   {action==='daily'?<div className="gu-quota-daily">
    <label className="gu-quota-toggle"><input type="checkbox" checked={daily} disabled={busy||!!pending} onChange={e=>setDaily(e.target.checked)}/> <span>开启每日上限</span></label>
    {daily?<label>每日上限（Token）<input {...itemProps} inputMode="numeric" required value={limit} disabled={busy||!!pending} onChange={e=>setLimit(e.target.value)}/></label>:<p>未设置每日上限，仍受可用额度限制。</p>}
   </div>:<label>调整数量（Token）<input {...itemProps} inputMode="numeric" required value={amount} disabled={busy||!!pending} onChange={e=>setAmount(e.target.value)}/></label>}
   {issue&&<p id="gu-quota-error" role="alert">{issue}</p>}
   {action==='grant'&&<p className="gu-quota-note">租户余额已扣除使用和预留，可分配额按租户总额减去各账号净分配计算。
    {quota.inheritsTenant&&'首次分配后改用独立额度，已有用量和预留也会扣除。回收至零不会恢复共享额度。'}</p>}
   {action==='daily'&&daily&&tokens==='0'&&<p>保存后将暂停该账号的 Token 使用。</p>}
   <label>调整原因（必填）<input required maxLength={160} value={reason} disabled={busy||!!pending} onChange={e=>setReason(e.target.value)}/></label>
   {!issue&&!pending&&!reason.trim()&&!notice&&<p className="gu-quota-note">填写调整原因后即可保存。</p>}
   </div>
  </>}
  </div>
 </ConfirmDialog>;
}
