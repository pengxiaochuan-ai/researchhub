import React,{useEffect,useRef,useState} from 'react';
import {Button} from '../shared/Components.jsx';
import {encode,request,tokens} from './api.js';

const storagePrefix=user=>'rh.platform.pending.'+encode(user.id)+'.';
const storageKey=(user,key)=>storagePrefix(user)+key;

function readPending(user) {
  const prefix=storagePrefix(user);
  const scope=new Set(user.tenants.map(t=>t.id));
  const pending=[];
  try {
    for(let i=0;i<localStorage.length;i++) {
      const name=localStorage.key(i);
      if(!name?.startsWith(prefix))continue;
      let op;
      try{op=JSON.parse(localStorage.getItem(name));}catch{continue;}
      if(scope.has(op?.tenantId) && /^[0-9a-f-]{36}$/.test(op.key) && name===storageKey(user,op.key)
        && /^[a-f0-9]{64}$/.test(op.digest) && (!op.row || /^[\w-]{1,120}$/.test(op.row)))pending.push(op);
    }
  } catch {}
  return pending;
}

function remove(user,op) {
  try {localStorage.removeItem(storageKey(user,op.key));} catch {}
}

function outcome(data,key) {
  if (data?.key!==key || data?.status!=='completed') throw new Error('尚未收到完成回执。');
  return data;
}

async function lookup(op) {
  const result=await request('/tokens/operations/'+encode(op.key)+'?tenantId='+encode(op.tenantId));
  return outcome(result,op.key);
}

// No passwords, reasons, evidence or replayable requests in persistent storage.
async function inputDigest(key,path,input) {
  const canonical=JSON.stringify([key,path,Object.entries(input).sort(([a],[b])=>a.localeCompare(b))]);
  const result=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical));
  return Array.from(new Uint8Array(result),v=>v.toString(16).padStart(2,'0')).join('');
}

function Pending({op,tenant,finish,open}) {
  const [state,setState]=useState('checking');
  const checking=useRef(false);
  async function verify(retry,trigger) {
    if(checking.current)return;
    checking.current=true;
    setState('checking');
    try {
      finish(op,await lookup(op));
    } catch(e) {
      setState(e.status===404?'missing':'unknown');
      if(retry && e.status===404)open({tenant,trigger,retry:op,item:op.row?{id:op.row}:null});
    } finally {checking.current=false;}
  }
  useEffect(()=>{void verify(false);},[]);
  const allowed=tenant?.status==='active'&&tenant.permissions?.includes(op.row?'resolve':'adjust');
  return <div className="pt-alert pt-row" role="status">
    <span>{tenant?.name||op.tenantId} · {op.row?'预留核对':(op.action==='grant'?'增额 ':'回收 ')+tokens(op.amount)} · {state==='checking'?'正在核对处理结果，请勿重复提交。':
      state==='missing'?'暂未查到回执。请核对原单，仅按原内容重试。':'处理结果尚未确认，请勿重复提交。'}
      <small>操作单号 {op.key}</small></span>
    <div className="pt-actions">
      <Button disabled={state==='checking'} onClick={()=>verify(false)}>继续核对</Button>
      {allowed&&state==='missing'&&<Button onClick={e=>verify(true,e.currentTarget)}>按原单重试</Button>}
    </div>
  </div>;
}

export function useRecovery({user,items,view,refresh,open,setAction,clearDraft}) {
  const readAll=()=>readPending(user);
  const [pending,setPending]=useState(readAll);
  const [receipt,setReceipt]=useState(null);
  const [revision,setRevision]=useState(0);
  function finish(op,data) {
    remove(user,op);
    clearDraft(op);
    setReceipt({...data,tenantId:op.tenantId});
    setPending(list=>list.filter(v=>v.key!==op.key));
    refresh();
  }
  function sync() {
    setPending(readAll());
    setRevision(n=>n+1);
  }
  useEffect(()=>{
    function changed(e){if(e.key?.startsWith('rh.platform.pending.'))sync();}
    addEventListener('storage',changed);
    return ()=>removeEventListener('storage',changed);
  },[]);
  useEffect(()=>setReceipt(null),[view]);
  async function commit(path,tenantId,input,row,retry) {
    const held=readAll();
    const prior=held.find(op=>op.key===retry?.key);
    if(!retry&&held.some(op=>op.tenantId===tenantId && (row ? op.row===row :
      op.action===input.action && op.amount===input.amount))) {
      sync();
      throw new Error('同一笔操作尚未核实，请关闭后选「按原单重试」。');
    }
    if(prior?.key!==retry?.key) {
      sync();
      throw new Error('该租户的原单状态已变化，请关闭后核对原单。');
    }
    const key=retry?.key??crypto.randomUUID();
    const digest=await inputDigest(key,path,input);
    const op={key,tenantId,row,action:input.action,amount:input.amount,digest};
    if(retry) {
      if(digest!==prior.digest)throw new Error('输入内容、额度或依据已变化。请核实原输入，不能变更原单。');
      try {
        finish(op,await lookup(op));
        setAction(null);
        return;
      } catch(e) {
        if(e.status!==404)throw new Error('未能核对原单，暂未重试。请恢复连接后继续核对。');
      }
    }
    try {localStorage.setItem(storageKey(user,key),JSON.stringify(op));}
    catch {throw new Error('无法保存操作单号。请允许浏览器使用本机存储，再重新预览。');}
    let data;
    try {
      data=outcome(await request(path+'/confirm',{...input,key}),key);
    } catch(e) {
      if([400,409,422,429].includes(e.status)) {
        remove(user,op);
        sync();
        throw e;
      }
      setAction(null);
      sync();
      return;
    }
    setAction(null);
    finish(op,data);
  }
  const notices=<>
    {pending.map(op=><Pending key={op.key+revision} {...{op,finish,open}} tenant={items.find(t=>t.id===op.tenantId)}/>)}
    {receipt&&<div className="pt-success pt-row" role="status">
      <span>{items.find(t=>t.id===receipt.tenantId)?.name||receipt.tenantId} · {receipt.message} {tokens(receipt.amount)} Token
        {receipt.before!=null&&receipt.after!=null&&<>（{tokens(receipt.before)} → {tokens(receipt.after)}）</>}
        <small>操作单号 {receipt.key}</small></span>
      <Button onClick={()=>setReceipt(null)}>关闭</Button>
    </div>}
  </>;
  return {notices,commit};
}
