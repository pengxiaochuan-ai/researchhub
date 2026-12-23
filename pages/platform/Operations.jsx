import React,{useEffect,useRef,useState} from 'react';
import ConfirmDialog from '../shared/ConfirmDialog.jsx';
import {ProviderEvidence} from './ProviderEvidence.jsx';
import {useRecovery} from './Recovery.jsx';
import {dateText,encode,request,tokens} from './api.js';

export function Operations({user,action,setAction,refresh,items,view,children}) {
  const draft=useRef(null);
  useEffect(()=>{draft.current=null;},[view]);
  function open(target) {
    const id=JSON.stringify([target.tenant.id,target.item?.id]);
    if(draft.current?.id!==id)draft.current={id,action:'grant',amount:'',reason:'',evidence:''};
    if(target.retry){
      draft.current.action=target.retry.action;
      draft.current.amount=target.retry.amount||'';
    }
    setAction(target);
  }
  function clearDraft(op) {
    if(draft.current?.id===JSON.stringify([op.tenantId,op.row]))draft.current=null;
  }
  const recovery=useRecovery({user,items,view,refresh,open,setAction,clearDraft});
  return <>
    {recovery.notices}
    {children(open)}
    {action&&<OperationDialog {...action} draft={draft.current} commit={recovery.commit} close={()=>setAction(null)}/>}
  </>;
}

function OperationDialog({tenant,item,trigger,draft,commit,close,retry}) {
  const [input,setInput]=useState(draft);
  const [preview,setPreview]=useState(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const lock=useRef(false);
  const path='/tokens/tenants/'+encode(tenant.id)+(item?'/reconciliations/'+encode(item.id):'/adjustments');
  const {action,amount,reason,evidence}=input;
  const reclaim=action==='reclaim';
  const validAmount=/^[1-9]\d{0,9}$/.test(amount)&&BigInt(amount)<=1000000000n;
  const adjustment={action,amount,reason:reason.trim()};
  const verifiedRelease=preview?.provider?.state==='verified_no_charge';
  const reference=verifiedRelease?preview.provider.evidenceRef||'':evidence.trim();
  const validReference=/^[A-Za-z0-9][A-Za-z0-9.:/_-]{11,119}$/.test(reference);
  const release=preview?.canRelease;
  const blocked=item&&preview&&!release&&!preview.canSettle;
  const disabled=item ? release&&!validReference : !preview&&(!validAmount||!reason.trim());
  function field(name) {
    return {disabled:busy||!!retry&&['amount','action'].includes(name),value:input[name],onChange:e=>{
      draft[name]=e.target.value;
      setInput({...draft});
      setError('');
    }};
  }
  async function next() {
    if(lock.current||disabled)return;
    if(blocked){close();return;}
    setBusy(true);
    lock.current=true;
    setError('');
    try {
      if(!preview){
        const data=await request(path+'/preview',item?{}:adjustment);
        setPreview(data);
        return;
      }
      const body=item?{action:release?'release':'settle',evidence:release?reference:''}:adjustment;
      await commit(path,tenant.id,{...body,fingerprint:preview.fingerprint},item?.id,retry);
    } catch(e) {
      setError(e.message);
      setPreview(null);
    } finally {setBusy(false);lock.current=false;}
  }
  useEffect(()=>{if(item)void next();},[]);
  const confirmLabel=busy?(preview?'正在提交…':'正在核对…'):!preview?(item?'重新核对':'预览调整')
    :blocked?'关闭':item?(release?'已核实未计费，确认释放':'确认按实际用量结算'):reclaim?'确认回收':'确认增加';
  return <ConfirmDialog title={item?'核对单笔预留':'调整额度'} returnFocus={trigger} onConfirm={next}
    onCancel={()=>{if(preview&&!item){setPreview(null);return;}close();}} cancelLabel={preview&&!item?'返回修改':'取消'}
    danger={!!preview&&(item?!!release:reclaim)} busy={busy} acknowledgeOnly={!!blocked}
    confirmDisabled={!!disabled} confirmLabel={confirmLabel}>
    <p><strong>{tenant.name}</strong></p>
    {retry&&<p className="pt-alert">仅可按原单重试。{item?retry.action==='release'?'请核对原凭证编号。':'请核对原用量。':'请填写原调整原因。'}</p>}
    {error&&<p role="alert" className="pt-error">{error}</p>}
    {!item&&!preview&&<div className="pt-form">
      <p>总额度 {tokens(tenant.allocated)} · 可回收 {tokens(tenant.reclaimable)} Token</p>
      <label>调整方式<select {...field('action')}><option value="grant">增加</option><option value="reclaim">回收</option></select></label>
      <label>调整数量（Token）<input inputMode="numeric" placeholder="请输入正整数" maxLength="10" {...field('amount')}/></label>
      {!validAmount&&amount&&<p className="pt-error">请输入 1 至 1,000,000,000 之间的整数。</p>}
      {reclaim&&<p className="pt-muted">回收时保留账号余额、已用量和预留。</p>}
      <label>调整原因<input maxLength="200" placeholder="请填写调整原因" {...field('reason')}/></label>
    </div>}
    {!item&&preview&&<>
      <p>本次{reclaim?'回收':'增加'} <strong>{tokens(amount)} Token</strong></p>
      <p>{reason}</p>
      <dl className="pt-lines">{[['总额度','allocated'],['剩余可用','remaining'],['还可分配','distributable']].map(([label,key])=>
        <div key={key}><dt>{label}</dt><dd>{tokens(preview.before[key])} → {tokens(preview.after[key])}</dd></div>)}</dl>
    </>}
    {item&&(preview||!retry)&&<>
      <p>{(preview||item).business} · {(preview||item).account} · {dateText((preview||item).time)}</p>
      <p>预留 {tokens((preview||item).reserved)} Token</p>
      <p style={{overflowWrap:'anywhere'}}>预留单号　{item.id}</p>
      {preview&&<ProviderEvidence item={preview}/>}
      {preview?.canSettle&&<p>本次按实际用量 <strong>{tokens(preview.actual)} Token</strong> 结算。</p>}
      {release&&verifiedRelease&&<p className="pt-alert">{validReference
        ?'请核对上述未计费凭证，仅释放本笔预留。'
        :'未取得有效核验凭证编号，请联系平台运维重新核实。'}</p>}
      {release&&!verifiedRelease&&<div className="pt-form">
        <p className="pt-alert">仅释放本笔预留。请先核实原请求未计费，不能仅依据返回状态释放。</p>
        <label>外部未计费凭证编号<input {...field('evidence')} maxLength="120" required/></label>
        {!validReference&&<p className="pt-muted">需 12–120 位，首位为字母或数字，可含 . : / _ -</p>}
      </div>}
    </>}
  </ConfirmDialog>;
}
